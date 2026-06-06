const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const Joi = require('joi');
const db = require('../db');
const { auth } = require('../middleware/auth');
const stripeClient = require('../services/stripe');
const { inviabenvenuto } = require('../services/email');

const router = express.Router();
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

function generateQrCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'HND-';
  for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function generateToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '30d' }
  );
}

async function getUniqueQr() {
  let qr_code, exists = true;
  while (exists) {
    qr_code = generateQrCode();
    const { rows } = await db.query('SELECT id FROM utenti WHERE qr_code = $1', [qr_code]);
    exists = !!rows[0];
  }
  return qr_code;
}

// ── REGISTRAZIONE ──────────────────────────────
router.post('/register', async (req, res) => {
  const schema = Joi.object({
    nome: Joi.string().min(2).max(100).required(),
    cognome: Joi.string().max(100).allow('').optional(),
    email: Joi.string().email().required(),
    password: Joi.string().min(6).required(),
    account_type: Joi.string().valid('privato', 'azienda', 'tecnico').required(),
    nome_azienda: Joi.string().max(200).allow('').optional(),
    zona: Joi.string().max(100).allow('').optional(),
  });

  const { error, value } = schema.validate(req.body);
  if (error) return res.status(400).json({ error: error.details[0].message });

  try {
    const existing = await db.query('SELECT id FROM utenti WHERE email = $1', [value.email]);
    if (existing.rows[0]) return res.status(409).json({ error: 'Email già registrata' });

    const password_hash = await bcrypt.hash(value.password, 12);
    const qr_code = await getUniqueQr();

    const trial_ends_at = value.account_type !== 'privato'
      ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
      : null;

    const { rows } = await db.query(`
      INSERT INTO utenti (nome, cognome, email, password_hash, account_type, nome_azienda, zona, qr_code, trial_ends_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING id, nome, cognome, email, account_type, nome_azienda, zona, qr_code, subscription_status, trial_ends_at
    `, [
      value.nome, value.cognome || null, value.email, password_hash,
      value.account_type, value.nome_azienda || null, value.zona || null,
      qr_code, trial_ends_at
    ]);

    const user = rows[0];

    // Crea customer Stripe
    if (value.account_type !== 'privato') {
      const customer = await stripeClient.customers.create({
        email: user.email,
        name: value.nome_azienda || `${value.nome} ${value.cognome || ''}`.trim(),
        metadata: { user_id: user.id, account_type: value.account_type }
      });
      await db.query('UPDATE utenti SET stripe_customer_id = $1 WHERE id = $2', [customer.id, user.id]);
    }

    // Email benvenuto
    try { await inviabenvenuto(user); } catch (e) { console.error('Email benvenuto fallita:', e.message); }

    res.status(201).json({ token: generateToken(user), user, trial_ends_at });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Errore interno' });
  }
});

// ── LOGIN ──────────────────────────────────────
router.post('/login', async (req, res) => {
  const schema = Joi.object({
    email: Joi.string().email().required(),
    password: Joi.string().required(),
  });

  const { error, value } = schema.validate(req.body);
  if (error) return res.status(400).json({ error: error.details[0].message });

  try {
    const { rows } = await db.query('SELECT * FROM utenti WHERE email = $1', [value.email]);
    const user = rows[0];
    if (!user || !user.password_hash) return res.status(401).json({ error: 'Credenziali non valide' });

    const valid = await bcrypt.compare(value.password, user.password_hash);
    if (!valid) return res.status(401).json({ error: 'Credenziali non valide' });

    const { password_hash, ...safeUser } = user;
    res.json({ token: generateToken(user), user: safeUser });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Errore interno' });
  }
});

// ── GOOGLE OAUTH ───────────────────────────────
router.post('/google', async (req, res) => {
  const { google_token } = req.body;
  if (!google_token) return res.status(400).json({ error: 'Token Google mancante' });

  try {
    // Verifica token con libreria ufficiale Google
    const ticket = await googleClient.verifyIdToken({
      idToken: google_token,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();
    const { sub: google_id, email, given_name: nome, family_name: cognome, picture: avatar_url } = payload;

    // Cerca utente esistente per google_id o email
    let { rows } = await db.query(
      'SELECT * FROM utenti WHERE google_id = $1 OR email = $2',
      [google_id, email]
    );
    let user = rows[0];
    let is_new = false;

    if (!user) {
      is_new = true;
      const qr_code = await getUniqueQr();
      const result = await db.query(`
        INSERT INTO utenti (nome, cognome, email, google_id, avatar_url, account_type, qr_code)
        VALUES ($1, $2, $3, $4, $5, 'privato', $6)
        RETURNING *
      `, [nome, cognome || null, email, google_id, avatar_url || null, qr_code]);
      user = result.rows[0];
      try { await inviabenvenuto(user); } catch (e) {}
    } else if (!user.google_id) {
      await db.query(
        'UPDATE utenti SET google_id = $1, avatar_url = COALESCE(avatar_url, $2) WHERE id = $3',
        [google_id, avatar_url, user.id]
      );
    }

    const { password_hash, ...safeUser } = user;
    res.json({ token: generateToken(user), user: safeUser, is_new });
  } catch (err) {
    console.error('Google OAuth error:', err);
    res.status(401).json({ error: 'Token Google non valido' });
  }
});

// ── PROFILO ────────────────────────────────────
router.get('/me', auth, async (req, res) => {
  const { password_hash, ...user } = req.user;
  res.json(user);
});

router.put('/me', auth, async (req, res) => {
  const allowed = ['nome','cognome','nome_azienda','zona','notifiche_attive','lingua','push_subscription'];
  const updates = {};
  allowed.forEach(k => { if (req.body[k] !== undefined) updates[k] = req.body[k]; });

  if (!Object.keys(updates).length) return res.status(400).json({ error: 'Nessun campo da aggiornare' });

  try {
    const fields = Object.keys(updates);
    const setClause = fields.map((f, i) => `${f} = $${i + 2}`).join(', ');
    const { rows } = await db.query(
      `UPDATE utenti SET ${setClause} WHERE id = $1 RETURNING *`,
      [req.user.id, ...fields.map(f => updates[f])]
    );
    const { password_hash, ...user } = rows[0];
    res.json(user);
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

// ── CAMBIO PASSWORD ────────────────────────────
router.post('/change-password', auth, async (req, res) => {
  const { vecchia_password, nuova_password } = req.body;
  if (!vecchia_password || !nuova_password) return res.status(400).json({ error: 'Campi mancanti' });
  if (nuova_password.length < 6) return res.status(400).json({ error: 'Password troppo corta' });

  try {
    if (!req.user.password_hash) return res.status(400).json({ error: 'Account Google — usa Google per accedere' });
    const valid = await bcrypt.compare(vecchia_password, req.user.password_hash);
    if (!valid) return res.status(401).json({ error: 'Password attuale non corretta' });

    const hash = await bcrypt.hash(nuova_password, 12);
    await db.query('UPDATE utenti SET password_hash = $1 WHERE id = $2', [hash, req.user.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

// ── ELIMINA ACCOUNT ────────────────────────────
router.delete('/elimina-account', auth, async (req, res) => {
  const { password } = req.body;
  try {
    if (req.user.password_hash) {
      if (!password) return res.status(400).json({ error: 'Password richiesta' });
      const valid = await bcrypt.compare(password, req.user.password_hash);
      if (!valid) return res.status(401).json({ error: 'Password non corretta' });
    }
    // Cancella abbonamento Stripe se attivo
    if (req.user.stripe_subscription_id) {
      try {
        await stripeClient.subscriptions.cancel(req.user.stripe_subscription_id);
      } catch (e) {}
    }
    await db.query('DELETE FROM utenti WHERE id = $1', [req.user.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

module.exports = router;

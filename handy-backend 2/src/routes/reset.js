const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { inviaResetPassword } = require('../services/email');

const router = express.Router();

// ── RICHIEDI RESET PASSWORD ───────────────────
router.post('/reset-richiedi', async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: 'Email obbligatoria' });

  try {
    const { rows } = await db.query('SELECT * FROM utenti WHERE email = $1', [email]);
    // Risponde sempre ok per non rivelare se l'email esiste
    if (!rows[0]) return res.json({ success: true });

    const token = crypto.randomBytes(32).toString('hex');
    const expires = new Date(Date.now() + 60 * 60 * 1000); // 1 ora

    await db.query(`
      INSERT INTO reset_tokens (utente_id, token, expires_at)
      VALUES ($1, $2, $3)
      ON CONFLICT (utente_id) DO UPDATE SET token = $2, expires_at = $3
    `, [rows[0].id, token, expires]);

    await inviaResetPassword(rows[0], token);
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Errore interno' });
  }
});

// ── VERIFICA TOKEN ────────────────────────────
router.get('/reset-verifica/:token', async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT rt.*, u.email FROM reset_tokens rt
      JOIN utenti u ON rt.utente_id = u.id
      WHERE rt.token = $1 AND rt.expires_at > NOW()
    `, [req.params.token]);

    if (!rows[0]) return res.status(400).json({ error: 'Token non valido o scaduto' });
    res.json({ valid: true, email: rows[0].email });
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

// ── RESET PASSWORD ────────────────────────────
router.post('/reset-conferma', async (req, res) => {
  const { token, nuova_password } = req.body;
  if (!token || !nuova_password) return res.status(400).json({ error: 'Campi mancanti' });
  if (nuova_password.length < 6) return res.status(400).json({ error: 'Password troppo corta (min 6 caratteri)' });

  try {
    const { rows } = await db.query(`
      SELECT * FROM reset_tokens WHERE token = $1 AND expires_at > NOW()
    `, [token]);

    if (!rows[0]) return res.status(400).json({ error: 'Token non valido o scaduto' });

    const hash = await bcrypt.hash(nuova_password, 12);
    await db.query('UPDATE utenti SET password_hash = $1 WHERE id = $2', [hash, rows[0].utente_id]);
    await db.query('DELETE FROM reset_tokens WHERE token = $1', [token]);

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

module.exports = router;

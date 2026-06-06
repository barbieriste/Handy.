const express = require('express');
const db = require('../db');
const { auth } = require('../middleware/auth');

const router = express.Router();

// Lista notifiche
router.get('/', auth, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT * FROM notifiche
      WHERE utente_id = $1
      ORDER BY created_at DESC
      LIMIT 50
    `, [req.user.id]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

// Contatore non lette
router.get('/non-lette', auth, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT COUNT(*) as count FROM notifiche
      WHERE utente_id = $1 AND letta = false
    `, [req.user.id]);
    res.json({ count: parseInt(rows[0].count) });
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

// Segna una notifica come letta
router.patch('/:id/letta', auth, async (req, res) => {
  try {
    await db.query(
      'UPDATE notifiche SET letta = true WHERE id = $1 AND utente_id = $2',
      [req.params.id, req.user.id]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

// Segna tutte come lette
router.patch('/segna-tutte', auth, async (req, res) => {
  try {
    await db.query(
      'UPDATE notifiche SET letta = true WHERE utente_id = $1',
      [req.user.id]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

// Salva push subscription (per notifiche push)
router.post('/push-subscription', auth, async (req, res) => {
  const { subscription } = req.body;
  if (!subscription) return res.status(400).json({ error: 'Subscription mancante' });
  try {
    await db.query(
      'UPDATE utenti SET push_subscription = $1 WHERE id = $2',
      [JSON.stringify(subscription), req.user.id]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

// Rimuovi push subscription
router.delete('/push-subscription', auth, async (req, res) => {
  try {
    await db.query(
      'UPDATE utenti SET push_subscription = NULL WHERE id = $1',
      [req.user.id]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

module.exports = router;

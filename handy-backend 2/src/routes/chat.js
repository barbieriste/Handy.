const express = require('express');
const db = require('../db');
const { auth } = require('../middleware/auth');
const notifiche = require('../services/notifiche');

const router = express.Router();

// Le mie conversazioni
router.get('/', auth, async (req, res) => {
  try {
    let query;
    if (req.user.account_type === 'tecnico') {
      query = `
        SELECT c.*, 
               u.nome || ' ' || COALESCE(u.cognome,'') as altro_nome,
               u.account_type as altro_tipo,
               u.zona as altro_zona,
               (SELECT COUNT(*) FROM messaggi m WHERE m.conversazione_id = c.id AND m.letto = false AND m.mittente_id != $1) as non_letti,
               (SELECT testo FROM messaggi m WHERE m.conversazione_id = c.id ORDER BY m.created_at DESC LIMIT 1) as ultimo_messaggio,
               (SELECT created_at FROM messaggi m WHERE m.conversazione_id = c.id ORDER BY m.created_at DESC LIMIT 1) as ultimo_messaggio_at
        FROM conversazioni c
        JOIN utenti u ON c.cliente_id = u.id
        WHERE c.tecnico_id = $1
        ORDER BY ultimo_messaggio_at DESC NULLS LAST
      `;
    } else {
      query = `
        SELECT c.*,
               u.nome || ' ' || COALESCE(u.cognome,'') as altro_nome,
               u.nome_azienda as tecnico_azienda,
               u.zona as altro_zona,
               (SELECT COUNT(*) FROM messaggi m WHERE m.conversazione_id = c.id AND m.letto = false AND m.mittente_id != $1) as non_letti,
               (SELECT testo FROM messaggi m WHERE m.conversazione_id = c.id ORDER BY m.created_at DESC LIMIT 1) as ultimo_messaggio,
               (SELECT created_at FROM messaggi m WHERE m.conversazione_id = c.id ORDER BY m.created_at DESC LIMIT 1) as ultimo_messaggio_at
        FROM conversazioni c
        JOIN utenti u ON c.tecnico_id = u.id
        WHERE c.cliente_id = $1
        ORDER BY ultimo_messaggio_at DESC NULLS LAST
      `;
    }

    const { rows } = await db.query(query, [req.user.id]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

// Messaggi di una conversazione
router.get('/:conversazione_id/messaggi', auth, async (req, res) => {
  try {
    // Verifica accesso
    const conv = await db.query(
      'SELECT * FROM conversazioni WHERE id = $1 AND (cliente_id = $2 OR tecnico_id = $2)',
      [req.params.conversazione_id, req.user.id]
    );
    if (!conv.rows[0]) return res.status(404).json({ error: 'Conversazione non trovata' });

    const { rows } = await db.query(`
      SELECT m.*, u.nome as mittente_nome, u.account_type as mittente_tipo
      FROM messaggi m
      JOIN utenti u ON m.mittente_id = u.id
      WHERE m.conversazione_id = $1
      ORDER BY m.created_at ASC
    `, [req.params.conversazione_id]);

    // Segna come letti
    await db.query(`
      UPDATE messaggi SET letto = true
      WHERE conversazione_id = $1 AND mittente_id != $2 AND letto = false
    `, [req.params.conversazione_id, req.user.id]);

    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

// Invia messaggio
router.post('/:conversazione_id/messaggi', auth, async (req, res) => {
  const { testo, diagnosi_id, tipo } = req.body;
  if (!testo && !diagnosi_id) return res.status(400).json({ error: 'Messaggio vuoto' });

  try {
    const conv = await db.query(
      'SELECT * FROM conversazioni WHERE id = $1 AND (cliente_id = $2 OR tecnico_id = $2)',
      [req.params.conversazione_id, req.user.id]
    );
    if (!conv.rows[0]) return res.status(404).json({ error: 'Conversazione non trovata' });

    const { rows } = await db.query(`
      INSERT INTO messaggi (conversazione_id, mittente_id, testo, diagnosi_id, tipo)
      VALUES ($1, $2, $3, $4, $5) RETURNING *
    `, [req.params.conversazione_id, req.user.id, testo || null, diagnosi_id || null, tipo || 'testo']);

    const messaggio = rows[0];

    // Notifica destinatario
    const destId = conv.rows[0].cliente_id === req.user.id
      ? conv.rows[0].tecnico_id
      : conv.rows[0].cliente_id;

    const dest = await db.query('SELECT * FROM utenti WHERE id = $1', [destId]);
    if (dest.rows[0]) {
      await notifiche.invia(dest.rows[0], {
        titolo: `Messaggio da ${req.user.nome}`,
        corpo: testo || 'Ha inviato una diagnosi',
        tipo: 'nuovo_messaggio',
        data: { conversazione_id: req.params.conversazione_id }
      });
    }

    res.status(201).json(messaggio);
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

// Crea o trova conversazione tra cliente e tecnico
router.post('/trova-o-crea', auth, async (req, res) => {
  const { altro_id } = req.body;
  if (!altro_id) return res.status(400).json({ error: 'altro_id richiesto' });

  try {
    const altro = await db.query('SELECT * FROM utenti WHERE id = $1', [altro_id]);
    if (!altro.rows[0]) return res.status(404).json({ error: 'Utente non trovato' });

    let cliente_id, tecnico_id;
    if (req.user.account_type === 'tecnico') {
      tecnico_id = req.user.id;
      cliente_id = altro_id;
    } else {
      cliente_id = req.user.id;
      tecnico_id = altro_id;
    }

    // Cerca esistente
    let { rows } = await db.query(
      'SELECT * FROM conversazioni WHERE cliente_id = $1 AND tecnico_id = $2',
      [cliente_id, tecnico_id]
    );

    if (!rows[0]) {
      const result = await db.query(`
        INSERT INTO conversazioni (cliente_id, tecnico_id) VALUES ($1, $2) RETURNING *
      `, [cliente_id, tecnico_id]);
      rows = result.rows;
    }

    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

module.exports = router;

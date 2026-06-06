const express = require('express');
const db = require('../db');
const email = require("../services/email");
const { auth } = require('../middleware/auth');
const notifiche = require('../services/notifiche');

const router = express.Router();

// Tutte le mie diagnosi
router.get('/', auth, async (req, res) => {
  try {
    const { status } = req.query;
    let query = `
      SELECT d.*, i.nome as impianto_nome, i.tipo as impianto_tipo,
             u.nome || ' ' || COALESCE(u.cognome,'') as tecnico_nome
      FROM diagnosi d
      LEFT JOIN impianti i ON d.impianto_id = i.id
      LEFT JOIN utenti u ON d.tecnico_id = u.id
      WHERE d.utente_id = $1
    `;
    const params = [req.user.id];
    if (status) { query += ` AND d.status = $2`; params.push(status); }
    query += ' ORDER BY d.created_at DESC';

    const { rows } = await db.query(query, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

// Diagnosi dei clienti (lato tecnico)
router.get('/clienti', auth, async (req, res) => {
  if (req.user.account_type !== 'tecnico') return res.status(403).json({ error: 'Non autorizzato' });
  try {
    const { rows } = await db.query(`
      SELECT d.*, 
             u.nome || ' ' || COALESCE(u.cognome,'') as cliente_nome,
             u.zona as cliente_zona,
             i.nome as impianto_nome, i.tipo as impianto_tipo
      FROM diagnosi d
      JOIN utenti u ON d.utente_id = u.id
      LEFT JOIN impianti i ON d.impianto_id = i.id
      WHERE d.tecnico_id = $1
      ORDER BY d.status ASC, d.created_at DESC
    `, [req.user.id]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

// Crea diagnosi
router.post('/', auth, async (req, res) => {
  const { titolo, descrizione, severity, urgency, badge_label, percorso, checklist, impianto_id } = req.body;
  if (!titolo) return res.status(400).json({ error: 'Titolo obbligatorio' });

  try {
    // Trova il tecnico affiliato per questo impianto
    let tecnico_id = null;
    if (impianto_id) {
      const imp = await db.query('SELECT tecnico_id FROM impianti WHERE id = $1', [impianto_id]);
      tecnico_id = imp.rows[0]?.tecnico_id;
    }
    if (!tecnico_id) {
      // Cerca il tecnico principale dell'utente
      const rel = await db.query(
        'SELECT tecnico_id FROM tecnico_clienti WHERE cliente_id = $1 AND attivo = true LIMIT 1',
        [req.user.id]
      );
      tecnico_id = rel.rows[0]?.tecnico_id;
    }

    const { rows } = await db.query(`
      INSERT INTO diagnosi (utente_id, impianto_id, tecnico_id, titolo, descrizione, severity, urgency, badge_label, percorso, checklist)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING *
    `, [req.user.id, impianto_id || null, tecnico_id, titolo, descrizione, severity || 'warn', urgency, badge_label, JSON.stringify(percorso || []), JSON.stringify(checklist || [])]);

    const diagnosi = rows[0];

    // Notifica al tecnico
    if (tecnico_id) {
      const tecnico = await db.query('SELECT * FROM utenti WHERE id = $1', [tecnico_id]);
      if (tecnico.rows[0]) {
        try { await email.inviaNuovaDiagnosi(tecnico.rows[0], req.user, diagnosi); } catch(e) {}
        await notifiche.invia(tecnico.rows[0], {
          titolo: `Nuova diagnosi da ${req.user.nome}`,
          corpo: titolo,
          tipo: 'nuova_diagnosi',
          data: { diagnosi_id: diagnosi.id, utente_id: req.user.id }
        });
      }
    }

    res.status(201).json(diagnosi);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Errore interno' });
  }
});

// Segna come risolta
router.patch('/:id/risolvi', auth, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT * FROM diagnosi WHERE id = $1 AND (utente_id = $2 OR tecnico_id = $2)
    `, [req.params.id, req.user.id]);

    if (!rows[0]) return res.status(404).json({ error: 'Diagnosi non trovata' });

    const risolta_da = rows[0].utente_id === req.user.id ? 'cliente' : 'tecnico';
    const { rows: updated } = await db.query(`
      UPDATE diagnosi SET status = 'risolta', risolta_da = $1, risolta_at = NOW()
      WHERE id = $2 RETURNING *
    `, [risolta_da, req.params.id]);

    // Notifica all'altra parte
    const altroId = risolta_da === 'cliente' ? rows[0].tecnico_id : rows[0].utente_id;
    if (altroId) {
      const altro = await db.query('SELECT * FROM utenti WHERE id = $1', [altroId]);
      if (altro.rows[0]) {
        await notifiche.invia(altro.rows[0], {
          titolo: 'Diagnosi risolta',
          corpo: `"${rows[0].titolo}" è stata segnata come risolta`,
          tipo: 'diagnosi_risolta',
          data: { diagnosi_id: req.params.id }
        });
      }
    }

    res.json(updated[0]);
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

module.exports = router;

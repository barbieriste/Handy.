const express = require('express');
const Joi = require('joi');
const db = require('../db');
const { auth, requirePremium } = require('../middleware/auth');

const router = express.Router();

// Tutti i miei impianti
router.get('/', auth, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT i.*, u.nome || ' ' || COALESCE(u.cognome,'') as tecnico_nome, u.zona as tecnico_zona
      FROM impianti i
      LEFT JOIN utenti u ON i.tecnico_id = u.id
      WHERE i.utente_id = $1
      ORDER BY i.created_at DESC
    `, [req.user.id]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

// Impianti di un cliente (lato tecnico)
router.get('/cliente/:cliente_id', auth, async (req, res) => {
  if (req.user.account_type !== 'tecnico') return res.status(403).json({ error: 'Non autorizzato' });
  try {
    const { rows } = await db.query(
      'SELECT * FROM impianti WHERE utente_id = $1 ORDER BY created_at DESC',
      [req.params.cliente_id]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

// Singolo impianto
router.get('/:id', auth, async (req, res) => {
  try {
    const { rows } = await db.query(
      'SELECT * FROM impianti WHERE id = $1 AND utente_id = $2',
      [req.params.id, req.user.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Impianto non trovato' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

// Crea impianto
router.post('/', auth, async (req, res) => {
  const schema = Joi.object({
    nome: Joi.string().min(2).max(200).required(),
    tipo: Joi.string().valid('elettrico','caldaia','fotovoltaico','macchinario','compressore','rete').required(),
    tecnico_id: Joi.string().uuid().allow(null),
    indirizzo: Joi.string().max(300).allow(''),
    potenza_kw: Joi.number().allow(null),
    alimentazione: Joi.string().max(100).allow(''),
  });

  const { error, value } = schema.validate(req.body);
  if (error) return res.status(400).json({ error: error.details[0].message });

  // Limite impianti per privati (max 3 nel piano gratuito)
  if (req.user.account_type === 'privato') {
    const { rows } = await db.query(
      'SELECT COUNT(*) FROM impianti WHERE utente_id = $1', [req.user.id]
    );
    if (parseInt(rows[0].count) >= 3) {
      return res.status(403).json({
        error: 'Limite impianti raggiunto',
        code: 'LIMIT_REACHED',
        message: 'Il piano gratuito supporta massimo 3 impianti'
      });
    }
  }

  try {
    const { rows } = await db.query(`
      INSERT INTO impianti (utente_id, nome, tipo, tecnico_id, indirizzo, potenza_kw, alimentazione)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING *
    `, [req.user.id, value.nome, value.tipo, value.tecnico_id || null, value.indirizzo || null, value.potenza_kw || null, value.alimentazione || null]);
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

// Aggiorna impianto
router.put('/:id', auth, async (req, res) => {
  try {
    const existing = await db.query(
      'SELECT * FROM impianti WHERE id = $1 AND utente_id = $2',
      [req.params.id, req.user.id]
    );
    if (!existing.rows[0]) return res.status(404).json({ error: 'Impianto non trovato' });

    const allowed = ['nome','tipo','tecnico_id','indirizzo','marca_modello','anno_installazione',
      'matricola','potenza_kw','alimentazione','ultima_manutenzione','prossima_manutenzione',
      'ore_lavoro_attuali','ore_stimate_manutenzione','note','dati_extra','motori','stato','completeness'];

    const updates = {};
    allowed.forEach(k => { if (req.body[k] !== undefined) updates[k] = req.body[k]; });

    if (!Object.keys(updates).length) return res.status(400).json({ error: 'Nessun campo' });

    const fields = Object.keys(updates);
    const setClause = fields.map((f, i) => `${f} = $${i + 2}`).join(', ');
    const values = [req.params.id, ...fields.map(f => updates[f])];

    const { rows } = await db.query(
      `UPDATE impianti SET ${setClause} WHERE id = $1 RETURNING *`,
      values
    );
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

// Elimina impianto
router.delete('/:id', auth, async (req, res) => {
  try {
    const { rowCount } = await db.query(
      'DELETE FROM impianti WHERE id = $1 AND utente_id = $2',
      [req.params.id, req.user.id]
    );
    if (!rowCount) return res.status(404).json({ error: 'Impianto non trovato' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

module.exports = router;

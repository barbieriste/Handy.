const express = require('express');
const QRCode = require('qrcode');
const db = require('../db');
const { auth } = require('../middleware/auth');

const router = express.Router();

// Lista tecnici (per scelta durante registrazione) — ordinati per distanza
router.get('/', auth, async (req, res) => {
  try {
    const { lat, lng, q } = req.query;
    let query = `
      SELECT id, nome, cognome, nome_azienda, zona, qr_code, account_type, avatar_url,
             lat, lng
      FROM utenti WHERE account_type = 'tecnico'
    `;
    const params = [];

    if (q) {
      params.push(`%${q}%`);
      query += ` AND (nome ILIKE $${params.length} OR cognome ILIKE $${params.length} OR nome_azienda ILIKE $${params.length} OR zona ILIKE $${params.length})`;
    }

    // Ordine per distanza se coordinate disponibili
    if (lat && lng) {
      query += ` ORDER BY (lat - ${parseFloat(lat)})^2 + (lng - ${parseFloat(lng)})^2 ASC`;
    } else {
      query += ` ORDER BY nome_azienda ASC NULLS LAST, nome ASC`;
    }

    const { rows } = await db.query(query, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

// Il mio QR code (immagine SVG/PNG)
router.get('/mio-qr', auth, async (req, res) => {
  try {
    const qrData = JSON.stringify({
      id: req.user.id,
      tipo: req.user.account_type,
      codice: req.user.qr_code,
      nome: req.user.nome_azienda || req.user.nome
    });

    const qrSvg = await QRCode.toString(qrData, { type: 'svg', width: 300, margin: 2 });
    res.setHeader('Content-Type', 'image/svg+xml');
    res.send(qrSvg);
  } catch (err) {
    res.status(500).json({ error: 'Errore generazione QR' });
  }
});

// Scansiona QR — collega due utenti
router.post('/scansiona', auth, async (req, res) => {
  const { qr_data } = req.body;
  if (!qr_data) return res.status(400).json({ error: 'Dati QR mancanti' });

  try {
    let parsed;
    try { parsed = JSON.parse(qr_data); } catch {
      // Prova come codice testuale (HND-XXXX)
      const byCode = await db.query('SELECT * FROM utenti WHERE qr_code = $1', [qr_data]);
      if (!byCode.rows[0]) return res.status(404).json({ error: 'QR non riconosciuto' });
      parsed = { id: byCode.rows[0].id, tipo: byCode.rows[0].account_type };
    }

    const { id: altroId, tipo: altroTipo } = parsed;
    if (altroId === req.user.id) return res.status(400).json({ error: 'Non puoi scansionare il tuo QR' });

    // Regola: cliente+tecnico ok, cliente+cliente no
    const myType = req.user.account_type;
    if (myType === 'privato' && altroTipo === 'privato') {
      return res.status(400).json({ error: 'non_compatibile', message: 'Puoi collegarti solo a un tecnico o installatore' });
    }
    if (myType === 'azienda' && altroTipo === 'azienda') {
      return res.status(400).json({ error: 'non_compatibile', message: 'Puoi collegarti solo a un tecnico o installatore' });
    }

    const altro = await db.query('SELECT id, nome, cognome, nome_azienda, account_type, zona FROM utenti WHERE id = $1', [altroId]);
    if (!altro.rows[0]) return res.status(404).json({ error: 'Utente non trovato' });

    // Determina chi è cliente e chi tecnico
    let cliente_id, tecnico_id;
    if (myType === 'tecnico') {
      tecnico_id = req.user.id;
      cliente_id = altroId;
    } else {
      cliente_id = req.user.id;
      tecnico_id = altroId;
    }

    // Crea relazione (se non esiste)
    await db.query(`
      INSERT INTO tecnico_clienti (tecnico_id, cliente_id)
      VALUES ($1, $2)
      ON CONFLICT DO NOTHING
    `, [tecnico_id, cliente_id]);

    res.json({
      success: true,
      utente: altro.rows[0],
      messaggio: `Collegato con successo a ${altro.rows[0].nome_azienda || altro.rows[0].nome}`
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Errore interno' });
  }
});

// I miei clienti (lato tecnico)
router.get('/miei-clienti', auth, async (req, res) => {
  if (req.user.account_type !== 'tecnico') return res.status(403).json({ error: 'Non autorizzato' });
  try {
    const { rows } = await db.query(`
      SELECT u.id, u.nome, u.cognome, u.nome_azienda, u.account_type, u.zona, u.avatar_url,
             tc.created_at as collegato_da,
             (SELECT COUNT(*) FROM diagnosi d WHERE d.utente_id = u.id AND d.tecnico_id = $1 AND d.status != 'risolta') as diagnosi_aperte
      FROM tecnico_clienti tc
      JOIN utenti u ON tc.cliente_id = u.id
      WHERE tc.tecnico_id = $1 AND tc.attivo = true
      ORDER BY diagnosi_aperte DESC, u.nome ASC
    `, [req.user.id]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

// Scegli tecnico per un impianto
router.post('/scegli', auth, async (req, res) => {
  const { tecnico_id, impianto_id } = req.body;
  if (!tecnico_id) return res.status(400).json({ error: 'tecnico_id richiesto' });

  try {
    const tecnico = await db.query(
      'SELECT * FROM utenti WHERE id = $1 AND account_type = $2',
      [tecnico_id, 'tecnico']
    );
    if (!tecnico.rows[0]) return res.status(404).json({ error: 'Tecnico non trovato' });

    // Crea relazione cliente-tecnico
    await db.query(`
      INSERT INTO tecnico_clienti (tecnico_id, cliente_id)
      VALUES ($1, $2) ON CONFLICT DO NOTHING
    `, [tecnico_id, req.user.id]);

    // Se specificato un impianto, aggiorna il tecnico dell'impianto
    if (impianto_id) {
      await db.query(
        'UPDATE impianti SET tecnico_id = $1 WHERE id = $2 AND utente_id = $3',
        [tecnico_id, impianto_id, req.user.id]
      );
    }

    res.json({ success: true, tecnico: tecnico.rows[0] });
  } catch (err) {
    res.status(500).json({ error: 'Errore interno' });
  }
});

module.exports = router;

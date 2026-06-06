const jwt = require('jsonwebtoken');
const db = require('../db');

const auth = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Token mancante' });
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const { rows } = await db.query(
      'SELECT * FROM utenti WHERE id = $1',
      [decoded.id]
    );
    if (!rows[0]) return res.status(401).json({ error: 'Utente non trovato' });

    req.user = rows[0];
    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Token scaduto', code: 'TOKEN_EXPIRED' });
    }
    res.status(401).json({ error: 'Token non valido' });
  }
};

const requirePremium = (req, res, next) => {
  const { subscription_status, account_type, trial_ends_at } = req.user;
  if (account_type === 'privato') return next();

  const inTrial = trial_ends_at && new Date(trial_ends_at) > new Date();
  const isActive = subscription_status === 'active' || inTrial;

  if (!isActive) {
    return res.status(403).json({
      error: 'Abbonamento richiesto',
      code: 'SUBSCRIPTION_REQUIRED',
      trial_ended: !!trial_ends_at && !inTrial
    });
  }
  next();
};

const requireTecnico = (req, res, next) => {
  if (req.user.account_type !== 'tecnico') {
    return res.status(403).json({ error: 'Riservato ai tecnici' });
  }
  next();
};

module.exports = { auth, requirePremium, requireTecnico };

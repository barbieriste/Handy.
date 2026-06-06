require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { notifica3Giorni, notificaManutenzione, notificaAbbonamentiScadenza } = require('./services/notifiche');

const app = express();

// ── SICUREZZA ──────────────────────────────────
app.use(helmet());
app.use(cors({
  origin: (origin, cb) => {
    const allowed = [
      process.env.FRONTEND_URL,
      'http://localhost:3000',
      'http://localhost:8100',
      'capacitor://localhost',
      'ionic://localhost'
    ].filter(Boolean);
    if (!origin || allowed.includes(origin)) return cb(null, true);
    cb(new Error('CORS non consentito'));
  },
  credentials: true,
}));

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 100, standardHeaders: true, legacyHeaders: false });
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10 });
app.use('/api/', limiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/auth/reset-richiedi', authLimiter);

// ── BODY PARSING ───────────────────────────────
// Il webhook Stripe ha bisogno del raw body
app.use('/api/pagamenti/webhook', express.raw({ type: 'application/json' }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// ── ROUTES ─────────────────────────────────────
app.use('/api/auth', require('./routes/auth'));
app.use('/api/auth', require('./routes/reset'));
app.use('/api/impianti', require('./routes/impianti'));
app.use('/api/diagnosi', require('./routes/diagnosi'));
app.use('/api/chat', require('./routes/chat'));
app.use('/api/tecnici', require('./routes/tecnici'));
app.use('/api/pagamenti', require('./routes/pagamenti'));
app.use('/api/notifiche', require('./routes/notifiche'));

// ── HEALTH CHECK ───────────────────────────────
app.get('/health', (req, res) => res.json({
  status: 'ok',
  version: '1.0.0',
  timestamp: new Date().toISOString()
}));

// ── 404 ────────────────────────────────────────
app.use((req, res) => res.status(404).json({ error: 'Endpoint non trovato' }));

// ── ERROR HANDLER ──────────────────────────────
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Errore interno del server' });
});

// ── CRON JOBS ──────────────────────────────────
// Ogni ora: diagnosi aperte da 3 giorni
setInterval(notifica3Giorni, 60 * 60 * 1000);

// Ogni giorno alle 9:00: manutenzione in scadenza
function scheduleDailyAt9() {
  const now = new Date();
  const next = new Date(now);
  next.setHours(9, 0, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  setTimeout(() => {
    notificaManutenzione();
    setInterval(notificaManutenzione, 24 * 60 * 60 * 1000);
  }, next - now);
}
scheduleDailyAt9();

// Ogni giorno: abbonamenti in scadenza
setInterval(notificaAbbonamentiScadenza, 24 * 60 * 60 * 1000);

// ── START ──────────────────────────────────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n✅ Handy. Backend — porta ${PORT}`);
  console.log(`   Ambiente: ${process.env.NODE_ENV || 'development'}`);
  console.log(`   Frontend: ${process.env.FRONTEND_URL || 'non configurato'}\n`);
});

const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: parseInt(process.env.SMTP_PORT) || 587,
  secure: false,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

const FROM = `Handy. <${process.env.SMTP_USER}>`;

// ── TEMPLATE BASE ─────────────────────────────
function template(titolo, contenuto) {
  return `
<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    body { font-family: 'Helvetica Neue', Arial, sans-serif; background: #f5f5f5; margin: 0; padding: 0; }
    .container { max-width: 560px; margin: 40px auto; background: #fff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 24px rgba(0,0,0,0.08); }
    .header { background: #FF6B00; padding: 32px 40px; text-align: center; }
    .header h1 { color: #fff; font-size: 28px; font-weight: 800; margin: 0; letter-spacing: -0.5px; }
    .body { padding: 40px; }
    .body h2 { color: #111; font-size: 20px; font-weight: 700; margin-top: 0; }
    .body p { color: #555; font-size: 15px; line-height: 1.7; }
    .btn { display: inline-block; background: #FF6B00; color: #fff; text-decoration: none; font-weight: 700; font-size: 15px; padding: 14px 32px; border-radius: 50px; margin: 24px 0; }
    .code { background: #f5f5f5; border-radius: 10px; padding: 16px 24px; font-size: 28px; font-weight: 800; letter-spacing: 6px; color: #FF6B00; text-align: center; margin: 24px 0; }
    .footer { padding: 24px 40px; border-top: 1px solid #f0f0f0; color: #999; font-size: 13px; text-align: center; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header"><h1>Handy.</h1></div>
    <div class="body">
      <h2>${titolo}</h2>
      ${contenuto}
    </div>
    <div class="footer">
      Handy. — Il tuo assistente tecnico<br>
      <a href="${process.env.FRONTEND_URL}" style="color:#FF6B00;">app.handy.it</a>
    </div>
  </div>
</body>
</html>`;
}

// ── BENVENUTO ─────────────────────────────────
async function inviabenvenuto(utente) {
  await transporter.sendMail({
    from: FROM,
    to: utente.email,
    subject: 'Benvenuto su Handy. 👋',
    html: template('Benvenuto su Handy.', `
      <p>Ciao <strong>${utente.nome}</strong>,</p>
      <p>Il tuo account è stato creato con successo. Ora puoi diagnosticare i guasti dei tuoi impianti, parlare con il tuo tecnico e tenere tutto sotto controllo.</p>
      ${utente.account_type !== 'privato' ? `<p>Hai <strong>30 giorni di prova gratuita</strong> — nessuna carta richiesta per ora.</p>` : ''}
      <a class="btn" href="${process.env.FRONTEND_URL}">Apri Handy.</a>
      <p style="color:#999;font-size:13px;">Se non hai creato questo account, ignora questa email.</p>
    `)
  });
}

// ── RESET PASSWORD ────────────────────────────
async function inviaResetPassword(utente, token) {
  const url = `${process.env.FRONTEND_URL}?reset=${token}`;
  await transporter.sendMail({
    from: FROM,
    to: utente.email,
    subject: 'Reset password Handy.',
    html: template('Reimposta la tua password', `
      <p>Ciao <strong>${utente.nome}</strong>,</p>
      <p>Hai richiesto di reimpostare la password. Clicca il bottone qui sotto — il link è valido per <strong>1 ora</strong>.</p>
      <a class="btn" href="${url}">Reimposta password</a>
      <p style="color:#999;font-size:13px;">Se non hai richiesto il reset, ignora questa email. La tua password non cambierà.</p>
    `)
  });
}

// ── NUOVA DIAGNOSI (al tecnico) ───────────────
async function inviaNuovaDiagnosi(tecnico, cliente, diagnosi) {
  await transporter.sendMail({
    from: FROM,
    to: tecnico.email,
    subject: `Nuova diagnosi da ${cliente.nome} — Handy.`,
    html: template('Nuova diagnosi ricevuta', `
      <p>Ciao <strong>${tecnico.nome}</strong>,</p>
      <p><strong>${cliente.nome} ${cliente.cognome || ''}</strong> ha completato una diagnosi e te l'ha inviata.</p>
      <p><strong>Problema rilevato:</strong><br>${diagnosi.titolo}</p>
      <p><strong>Urgenza:</strong> ${diagnosi.urgency || 'Non specificata'}</p>
      <a class="btn" href="${process.env.FRONTEND_URL}">Apri Handy. per rispondere</a>
    `)
  });
}

// ── ABBONAMENTO ATTIVATO ──────────────────────
async function inviaAbbonamentoAttivato(utente) {
  await transporter.sendMail({
    from: FROM,
    to: utente.email,
    subject: 'Abbonamento Handy. attivato ✓',
    html: template('Abbonamento attivato', `
      <p>Ciao <strong>${utente.nome}</strong>,</p>
      <p>Il tuo abbonamento <strong>Handy. ${utente.account_type === 'azienda' ? 'Azienda' : 'Tecnico'}</strong> è stato attivato con successo.</p>
      <p>Hai accesso completo a tutte le funzionalità per i prossimi 12 mesi.</p>
      <a class="btn" href="${process.env.FRONTEND_URL}">Inizia subito</a>
    `)
  });
}

// ── ABBONAMENTO IN SCADENZA ───────────────────
async function inviaAbbonamentoScadenza(utente, giorni) {
  await transporter.sendMail({
    from: FROM,
    to: utente.email,
    subject: `Il tuo abbonamento Handy. scade tra ${giorni} giorni`,
    html: template('Abbonamento in scadenza', `
      <p>Ciao <strong>${utente.nome}</strong>,</p>
      <p>Il tuo abbonamento Handy. scade tra <strong>${giorni} giorni</strong>.</p>
      <p>Rinnova ora per non perdere l'accesso alle funzionalità premium.</p>
      <a class="btn" href="${process.env.FRONTEND_URL}?rinnova=1">Rinnova abbonamento</a>
    `)
  });
}

// ── DIAGNOSI ANCORA APERTA (reminder) ────────
async function inviaReminder3Giorni(utente, diagnosi) {
  await transporter.sendMail({
    from: FROM,
    to: utente.email,
    subject: 'La tua diagnosi è ancora aperta — Handy.',
    html: template('Diagnosi ancora aperta', `
      <p>Ciao <strong>${utente.nome}</strong>,</p>
      <p>La diagnosi "<strong>${diagnosi.titolo}</strong>" è ancora aperta da 3 giorni.</p>
      <p>Hai risolto il problema? Segnalo nell'app oppure contatta il tuo tecnico.</p>
      <a class="btn" href="${process.env.FRONTEND_URL}">Apri Handy.</a>
    `)
  });
}

module.exports = {
  inviabenvenuto,
  inviaResetPassword,
  inviaNuovaDiagnosi,
  inviaAbbonamentoAttivato,
  inviaAbbonamentoScadenza,
  inviaReminder3Giorni,
};

const webpush = require('web-push');
const db = require('../db');
const email = require('./email');

if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails(
    process.env.VAPID_EMAIL,
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );
}

// Invia notifica push + salva in-app
async function invia(utente, { titolo, corpo, tipo, data = {} }) {
  try {
    // Salva in-app
    await db.query(`
      INSERT INTO notifiche (utente_id, titolo, corpo, tipo, data)
      VALUES ($1, $2, $3, $4, $5)
    `, [utente.id, titolo, corpo, tipo, JSON.stringify(data)]);

    // Push se disponibile
    if (utente.push_subscription && utente.notifiche_attive !== false) {
      const payload = JSON.stringify({ titolo, corpo, tipo, data });
      await webpush.sendNotification(
        typeof utente.push_subscription === 'string'
          ? JSON.parse(utente.push_subscription)
          : utente.push_subscription,
        payload
      );
    }
  } catch (err) {
    if (err.statusCode !== 410) { // 410 = subscription scaduta
      console.error('Errore notifica push:', err.statusCode || err.message);
    }
    // Se subscription scaduta, rimuovila
    if (err.statusCode === 410) {
      await db.query('UPDATE utenti SET push_subscription = NULL WHERE id = $1', [utente.id]);
    }
  }
}

// Cron: diagnosi aperte da 3 giorni
async function notifica3Giorni() {
  try {
    const tre_giorni_fa = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    const { rows } = await db.query(`
      SELECT d.*, u.nome, u.email, u.push_subscription, u.notifiche_attive
      FROM diagnosi d
      JOIN utenti u ON d.utente_id = u.id
      WHERE d.status = 'aperta'
        AND d.created_at <= $1
        AND d.notifica_3gg_inviata = false
    `, [tre_giorni_fa]);

    for (const d of rows) {
      await invia(d, {
        titolo: 'Diagnosi ancora aperta',
        corpo: `"${d.titolo}" è aperta da 3 giorni.`,
        tipo: 'reminder_3gg',
        data: { diagnosi_id: d.id }
      });
      try { await email.inviaReminder3Giorni(d, d); } catch (e) {}
      await db.query('UPDATE diagnosi SET notifica_3gg_inviata = true WHERE id = $1', [d.id]);
    }

    if (rows.length) console.log(`[cron] Notifiche 3gg: ${rows.length}`);
  } catch (err) {
    console.error('[cron] Errore notifica3Giorni:', err);
  }
}

// Cron: manutenzione in scadenza
async function notificaManutenzione() {
  try {
    const oggi = new Date();
    const tra30 = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const { rows } = await db.query(`
      SELECT i.*, u.push_subscription, u.notifiche_attive, u.nome, u.email
      FROM impianti i
      JOIN utenti u ON i.utente_id = u.id
      WHERE i.prossima_manutenzione BETWEEN $1 AND $2
    `, [oggi, tra30]);

    for (const imp of rows) {
      const giorni = Math.ceil((new Date(imp.prossima_manutenzione) - oggi) / 86400000);
      await invia(imp, {
        titolo: 'Manutenzione in scadenza',
        corpo: `${imp.nome} — manutenzione tra ${giorni} giorni`,
        tipo: 'manutenzione_scadenza',
        data: { impianto_id: imp.id, giorni }
      });
    }
    if (rows.length) console.log(`[cron] Notifiche manutenzione: ${rows.length}`);
  } catch (err) {
    console.error('[cron] Errore notificaManutenzione:', err);
  }
}

// Cron: abbonamenti in scadenza (7 giorni prima)
async function notificaAbbonamentiScadenza() {
  try {
    const tra7 = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const oggi = new Date();
    const { rows } = await db.query(`
      SELECT * FROM utenti
      WHERE subscription_status = 'active'
        AND subscription_ends_at BETWEEN $1 AND $2
    `, [oggi, tra7]);

    for (const u of rows) {
      const giorni = Math.ceil((new Date(u.subscription_ends_at) - oggi) / 86400000);
      await invia(u, {
        titolo: 'Abbonamento in scadenza',
        corpo: `Il tuo abbonamento scade tra ${giorni} giorni`,
        tipo: 'abbonamento_scadenza',
        data: { giorni }
      });
      try { await email.inviaAbbonamentoScadenza(u, giorni); } catch (e) {}
    }
  } catch (err) {
    console.error('[cron] Errore notificaAbbonamentiScadenza:', err);
  }
}

module.exports = { invia, notifica3Giorni, notificaManutenzione, notificaAbbonamentiScadenza };

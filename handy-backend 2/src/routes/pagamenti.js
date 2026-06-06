const express = require('express');
const db = require('../db');
const { auth } = require('../middleware/auth');
const stripeClient = require('../services/stripe');

const router = express.Router();

// Crea sessione di pagamento Stripe Checkout
router.post('/checkout', auth, async (req, res) => {
  if (req.user.account_type === 'privato') {
    return res.status(400).json({ error: 'Il piano privato è gratuito' });
  }

  try {
    const priceId = req.user.account_type === 'azienda'
      ? process.env.STRIPE_PRICE_AZIENDA
      : process.env.STRIPE_PRICE_TECNICO;

    // Crea customer se non esiste
    let customerId = req.user.stripe_customer_id;
    if (!customerId) {
      const customer = await stripeClient.customers.create({
        email: req.user.email,
        name: req.user.nome_azienda || `${req.user.nome} ${req.user.cognome || ''}`,
        metadata: { user_id: req.user.id }
      });
      customerId = customer.id;
      await db.query('UPDATE utenti SET stripe_customer_id = $1 WHERE id = $2', [customerId, req.user.id]);
    }

    const session = await stripeClient.checkout.sessions.create({
      customer: customerId,
      payment_method_types: ['card'],
      line_items: [{ price: priceId, quantity: 1 }],
      mode: 'subscription',
      subscription_data: {
        trial_period_days: 30,
        metadata: { user_id: req.user.id, account_type: req.user.account_type }
      },
      success_url: `${process.env.FRONTEND_URL}?payment=success`,
      cancel_url: `${process.env.FRONTEND_URL}?payment=cancel`,
      metadata: { user_id: req.user.id },
      locale: 'it',
    });

    res.json({ url: session.url, session_id: session.id });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Errore Stripe' });
  }
});

// Portale clienti Stripe (gestione abbonamento)
router.post('/portal', auth, async (req, res) => {
  if (!req.user.stripe_customer_id) {
    return res.status(400).json({ error: 'Nessun abbonamento attivo' });
  }

  try {
    const session = await stripeClient.billingPortal.sessions.create({
      customer: req.user.stripe_customer_id,
      return_url: process.env.FRONTEND_URL,
    });
    res.json({ url: session.url });
  } catch (err) {
    res.status(500).json({ error: 'Errore Stripe' });
  }
});

// Stato abbonamento
router.get('/stato', auth, async (req, res) => {
  const { subscription_status, trial_ends_at, subscription_ends_at, account_type } = req.user;

  const inTrial = trial_ends_at && new Date(trial_ends_at) > new Date();
  const isActive = subscription_status === 'active' || inTrial;
  const daysLeft = trial_ends_at
    ? Math.max(0, Math.ceil((new Date(trial_ends_at) - new Date()) / (1000 * 60 * 60 * 24)))
    : null;

  res.json({
    account_type,
    subscription_status,
    in_trial: inTrial,
    days_left: daysLeft,
    is_active: isActive,
    trial_ends_at,
    subscription_ends_at,
  });
});

// Webhook Stripe
router.post('/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const sig = req.headers['stripe-signature'];
  let event;

  try {
    event = stripeClient.webhooks.constructEvent(req.body, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    return res.status(400).send(`Webhook error: ${err.message}`);
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object;
        const userId = session.metadata.user_id;
        await db.query(`
          UPDATE utenti SET
            subscription_status = 'active',
            stripe_subscription_id = $1
          WHERE id = $2
        `, [session.subscription, userId]);
        break;
      }

      case 'customer.subscription.updated': {
        const sub = event.data.object;
        const { rows } = await db.query(
          'SELECT id FROM utenti WHERE stripe_customer_id = $1', [sub.customer]
        );
        if (rows[0]) {
          const endsAt = sub.current_period_end
            ? new Date(sub.current_period_end * 1000)
            : null;
          await db.query(`
            UPDATE utenti SET
              subscription_status = $1,
              subscription_ends_at = $2
            WHERE id = $3
          `, [sub.status, endsAt, rows[0].id]);
        }
        break;
      }

      case 'customer.subscription.deleted': {
        const sub = event.data.object;
        const { rows } = await db.query(
          'SELECT id FROM utenti WHERE stripe_customer_id = $1', [sub.customer]
        );
        if (rows[0]) {
          await db.query(`
            UPDATE utenti SET subscription_status = 'canceled' WHERE id = $1
          `, [rows[0].id]);
        }
        break;
      }

      case 'invoice.paid': {
        const inv = event.data.object;
        const { rows } = await db.query(
          'SELECT id FROM utenti WHERE stripe_customer_id = $1', [inv.customer]
        );
        if (rows[0]) {
          await db.query(`
            INSERT INTO pagamenti (utente_id, stripe_invoice_id, importo, stato, piano)
            VALUES ($1, $2, $3, 'pagato', 'annuale')
          `, [rows[0].id, inv.id, inv.amount_paid]);
        }
        break;
      }
    }

    res.json({ received: true });
  } catch (err) {
    console.error('Webhook processing error:', err);
    res.status(500).json({ error: 'Errore elaborazione webhook' });
  }
});

module.exports = router;

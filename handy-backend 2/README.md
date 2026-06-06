# Handy. — Backend

Backend API per l'app Handy. — Node.js + Express + PostgreSQL + Stripe.

## Stack
- **Runtime**: Node.js 18+
- **Framework**: Express
- **Database**: PostgreSQL
- **Pagamenti**: Stripe (abbonamenti annuali)
- **Notifiche**: Web Push (VAPID)
- **Hosting**: Railway

---

## Deploy su Railway (passo per passo)

### 1. Crea account GitHub
1. Vai su github.com
2. Clic su "Sign up"
3. Inserisci email, password, username
4. Verifica email

### 2. Crea repository su GitHub
1. Dopo il login, clic su "New" (bottone verde)
2. Nome repository: `handy-backend`
3. Privato (Private)
4. Clic "Create repository"

### 3. Carica i file su GitHub
1. Nella pagina del repository, clic su "uploading an existing file"
2. Trascina tutti i file di questa cartella
3. Clic "Commit changes"

### 4. Crea account Railway
1. Vai su railway.app
2. Clic "Login with GitHub"
3. Autorizza Railway

### 5. Crea progetto Railway
1. Clic "New Project"
2. Scegli "Deploy from GitHub repo"
3. Seleziona `handy-backend`
4. Railway avvia il deploy automaticamente

### 6. Aggiungi PostgreSQL
1. Nel progetto Railway, clic "+ New"
2. Scegli "Database" → "PostgreSQL"
3. Railway crea il database e aggiunge DATABASE_URL automaticamente

### 7. Esegui lo schema del database
1. Nel pannello PostgreSQL di Railway, clic "Connect"
2. Copia la stringa di connessione
3. Apri TablePlus o pgAdmin
4. Connettiti e esegui il file `src/database.sql`

### 8. Configura le variabili d'ambiente
In Railway → il tuo servizio → "Variables", aggiungi:

```
JWT_SECRET=genera_una_stringa_lunga_casuale_qui
STRIPE_SECRET_KEY=sk_live_...
STRIPE_WEBHOOK_SECRET=whsec_...
STRIPE_PRICE_AZIENDA=price_...
STRIPE_PRICE_TECNICO=price_...
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...
VAPID_EMAIL=mailto:info@tuodominio.it
FRONTEND_URL=https://app.tuodominio.it
NODE_ENV=production
```

### 9. Configura Stripe
1. Vai su dashboard.stripe.com
2. Crea due prodotti: "Handy. Azienda" e "Handy. Tecnico"
3. Prezzo: 99€ + IVA, fatturazione annuale
4. Copia i Price ID nelle variabili Railway
5. Vai su Stripe → Webhooks → Add endpoint
6. URL: `https://tuo-backend.railway.app/api/pagamenti/webhook`
7. Eventi: `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`

---

## API Endpoints

### Auth
| Metodo | Endpoint | Descrizione |
|--------|----------|-------------|
| POST | `/api/auth/register` | Registrazione |
| POST | `/api/auth/login` | Login |
| POST | `/api/auth/google` | Login Google |
| GET | `/api/auth/me` | Profilo utente |
| PUT | `/api/auth/me` | Aggiorna profilo |

### Impianti
| Metodo | Endpoint | Descrizione |
|--------|----------|-------------|
| GET | `/api/impianti` | Lista impianti |
| POST | `/api/impianti` | Crea impianto |
| PUT | `/api/impianti/:id` | Aggiorna impianto |
| DELETE | `/api/impianti/:id` | Elimina impianto |

### Diagnosi
| Metodo | Endpoint | Descrizione |
|--------|----------|-------------|
| GET | `/api/diagnosi` | Lista diagnosi |
| POST | `/api/diagnosi` | Crea diagnosi |
| PATCH | `/api/diagnosi/:id/risolvi` | Segna risolta |

### Chat
| Metodo | Endpoint | Descrizione |
|--------|----------|-------------|
| GET | `/api/chat` | Conversazioni |
| GET | `/api/chat/:id/messaggi` | Messaggi |
| POST | `/api/chat/:id/messaggi` | Invia messaggio |
| POST | `/api/chat/trova-o-crea` | Apri conversazione |

### Tecnici
| Metodo | Endpoint | Descrizione |
|--------|----------|-------------|
| GET | `/api/tecnici` | Lista tecnici |
| GET | `/api/tecnici/mio-qr` | Il mio QR code |
| POST | `/api/tecnici/scansiona` | Scansiona QR |
| GET | `/api/tecnici/miei-clienti` | Lista clienti |
| POST | `/api/tecnici/scegli` | Scegli tecnico |

### Pagamenti
| Metodo | Endpoint | Descrizione |
|--------|----------|-------------|
| POST | `/api/pagamenti/checkout` | Avvia pagamento |
| POST | `/api/pagamenti/portal` | Gestisci abbonamento |
| GET | `/api/pagamenti/stato` | Stato abbonamento |
| POST | `/api/pagamenti/webhook` | Webhook Stripe |

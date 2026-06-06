-- ═══════════════════════════════════════════════
-- HANDY. — DATABASE SCHEMA
-- PostgreSQL
-- ═══════════════════════════════════════════════

-- Tipi enum
CREATE TYPE account_type AS ENUM ('privato', 'azienda', 'tecnico');
CREATE TYPE impianto_type AS ENUM ('elettrico', 'caldaia', 'fotovoltaico', 'macchinario', 'compressore', 'rete');
CREATE TYPE diagnosi_status AS ENUM ('aperta', 'in_attesa', 'risolta');
CREATE TYPE diagnosi_severity AS ENUM ('danger', 'warn', 'ok', 'info');
CREATE TYPE subscription_status AS ENUM ('trialing', 'active', 'past_due', 'canceled', 'none');

-- ═══════════════════════════════════════════════
-- UTENTI
-- ═══════════════════════════════════════════════
CREATE TABLE utenti (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome VARCHAR(100) NOT NULL,
  cognome VARCHAR(100),
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255),
  google_id VARCHAR(255) UNIQUE,
  account_type account_type NOT NULL DEFAULT 'privato',
  nome_azienda VARCHAR(200),
  indirizzo TEXT,
  lat DECIMAL(9,6),
  lng DECIMAL(9,6),
  zona VARCHAR(100),
  qr_code VARCHAR(20) UNIQUE NOT NULL,
  avatar_url TEXT,
  subscription_status subscription_status DEFAULT 'none',
  stripe_customer_id VARCHAR(255),
  stripe_subscription_id VARCHAR(255),
  trial_ends_at TIMESTAMP,
  subscription_ends_at TIMESTAMP,
  push_subscription JSONB,
  notifiche_attive BOOLEAN DEFAULT true,
  lingua VARCHAR(10) DEFAULT 'it',
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- ═══════════════════════════════════════════════
-- RELAZIONI TECNICO-CLIENTE
-- ═══════════════════════════════════════════════
CREATE TABLE tecnico_clienti (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tecnico_id UUID NOT NULL REFERENCES utenti(id) ON DELETE CASCADE,
  cliente_id UUID NOT NULL REFERENCES utenti(id) ON DELETE CASCADE,
  categoria impianto_type, -- null = tutti gli impianti
  attivo BOOLEAN DEFAULT true,
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(tecnico_id, cliente_id, categoria)
);

-- ═══════════════════════════════════════════════
-- IMPIANTI
-- ═══════════════════════════════════════════════
CREATE TABLE impianti (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  utente_id UUID NOT NULL REFERENCES utenti(id) ON DELETE CASCADE,
  tecnico_id UUID REFERENCES utenti(id) ON DELETE SET NULL,
  nome VARCHAR(200) NOT NULL,
  tipo impianto_type NOT NULL,
  indirizzo TEXT,
  lat DECIMAL(9,6),
  lng DECIMAL(9,6),
  stato VARCHAR(20) DEFAULT 'ok',
  -- Campi comuni
  marca_modello VARCHAR(200),
  anno_installazione INTEGER,
  matricola VARCHAR(100),
  potenza_kw DECIMAL(8,2),
  alimentazione VARCHAR(100),
  ultima_manutenzione DATE,
  prossima_manutenzione DATE,
  ore_lavoro_attuali INTEGER,
  ore_stimate_manutenzione INTEGER,
  note TEXT,
  -- Dati extra (JSON per campi specifici per tipo)
  dati_extra JSONB DEFAULT '{}',
  -- Motori (array JSON)
  motori JSONB DEFAULT '[]',
  -- Completamento scheda (0-100)
  completeness INTEGER DEFAULT 10,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- ═══════════════════════════════════════════════
-- DIAGNOSI
-- ═══════════════════════════════════════════════
CREATE TABLE diagnosi (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  utente_id UUID NOT NULL REFERENCES utenti(id) ON DELETE CASCADE,
  impianto_id UUID REFERENCES impianti(id) ON DELETE SET NULL,
  tecnico_id UUID REFERENCES utenti(id) ON DELETE SET NULL,
  -- Risultato diagnosi
  titolo VARCHAR(300) NOT NULL,
  descrizione TEXT,
  severity diagnosi_severity DEFAULT 'warn',
  urgency TEXT,
  badge_label VARCHAR(100),
  -- Percorso diagnosi
  percorso JSONB DEFAULT '[]',
  checklist JSONB DEFAULT '[]',
  -- Stato
  status diagnosi_status DEFAULT 'aperta',
  risolta_da VARCHAR(20), -- 'cliente' o 'tecnico'
  risolta_at TIMESTAMP,
  -- Notifica 3 giorni
  notifica_3gg_inviata BOOLEAN DEFAULT false,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- ═══════════════════════════════════════════════
-- CHAT / MESSAGGI
-- ═══════════════════════════════════════════════
CREATE TABLE conversazioni (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id UUID NOT NULL REFERENCES utenti(id) ON DELETE CASCADE,
  tecnico_id UUID NOT NULL REFERENCES utenti(id) ON DELETE CASCADE,
  ultima_diagnosi_id UUID REFERENCES diagnosi(id) ON DELETE SET NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(cliente_id, tecnico_id)
);

CREATE TABLE messaggi (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversazione_id UUID NOT NULL REFERENCES conversazioni(id) ON DELETE CASCADE,
  mittente_id UUID NOT NULL REFERENCES utenti(id) ON DELETE CASCADE,
  testo TEXT,
  diagnosi_id UUID REFERENCES diagnosi(id) ON DELETE SET NULL,
  tipo VARCHAR(20) DEFAULT 'testo', -- 'testo' | 'diagnosi' | 'immagine'
  letto BOOLEAN DEFAULT false,
  created_at TIMESTAMP DEFAULT NOW()
);

-- ═══════════════════════════════════════════════
-- NOTIFICHE
-- ═══════════════════════════════════════════════
CREATE TABLE notifiche (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  utente_id UUID NOT NULL REFERENCES utenti(id) ON DELETE CASCADE,
  titolo VARCHAR(200) NOT NULL,
  corpo TEXT,
  tipo VARCHAR(50),
  letta BOOLEAN DEFAULT false,
  data JSONB DEFAULT '{}',
  created_at TIMESTAMP DEFAULT NOW()
);

-- ═══════════════════════════════════════════════
-- PAGAMENTI / STRIPE
-- ═══════════════════════════════════════════════
CREATE TABLE pagamenti (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  utente_id UUID NOT NULL REFERENCES utenti(id) ON DELETE CASCADE,
  stripe_payment_intent_id VARCHAR(255),
  stripe_invoice_id VARCHAR(255),
  importo INTEGER NOT NULL, -- in centesimi
  valuta VARCHAR(3) DEFAULT 'eur',
  stato VARCHAR(50),
  piano VARCHAR(50),
  created_at TIMESTAMP DEFAULT NOW()
);

-- ═══════════════════════════════════════════════
-- INDICI
-- ═══════════════════════════════════════════════
CREATE INDEX idx_utenti_email ON utenti(email);
CREATE INDEX idx_utenti_qr ON utenti(qr_code);
CREATE INDEX idx_impianti_utente ON impianti(utente_id);
CREATE INDEX idx_diagnosi_utente ON diagnosi(utente_id);
CREATE INDEX idx_diagnosi_tecnico ON diagnosi(tecnico_id);
CREATE INDEX idx_diagnosi_status ON diagnosi(status);
CREATE INDEX idx_messaggi_conversazione ON messaggi(conversazione_id);
CREATE INDEX idx_notifiche_utente ON notifiche(utente_id, letto);

-- ═══════════════════════════════════════════════
-- FUNZIONE aggiornamento updated_at
-- ═══════════════════════════════════════════════
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_utenti_updated BEFORE UPDATE ON utenti FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER trg_impianti_updated BEFORE UPDATE ON impianti FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER trg_diagnosi_updated BEFORE UPDATE ON diagnosi FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ═══════════════════════════════════════════════
-- RESET PASSWORD TOKENS
-- ═══════════════════════════════════════════════
CREATE TABLE reset_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  utente_id UUID NOT NULL REFERENCES utenti(id) ON DELETE CASCADE UNIQUE,
  token VARCHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_reset_tokens_token ON reset_tokens(token);

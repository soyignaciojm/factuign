-- =====================================================
-- factuIGN — Initial Schema Migration
-- Applies to: Supabase (PostgreSQL)
-- =====================================================

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS pg_trgm; -- for full-text search

-- =====================================================
-- TENANTS (empresa propietaria de esta instancia)
-- =====================================================
CREATE TABLE IF NOT EXISTS tenants (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          VARCHAR(255) NOT NULL,
  logo_url      VARCHAR(500),
  nif_cif       VARCHAR(20),
  business_address TEXT,
  phone         VARCHAR(30),
  email         VARCHAR(255),
  bank_info     JSONB DEFAULT '{}'::JSONB,
  primary_color   VARCHAR(7) DEFAULT '#C4973A',
  secondary_color VARCHAR(7) DEFAULT '#1A1208',
  invoice_prefix  VARCHAR(10) DEFAULT 'FAC',
  quote_prefix    VARCHAR(10) DEFAULT 'PRE',
  currency        VARCHAR(3) DEFAULT 'EUR',
  tax_rate        DECIMAL(5,2) DEFAULT 21.00,
  payment_terms   INTEGER DEFAULT 30,
  footer_text     TEXT,
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);

-- =====================================================
-- USERS (mapped from Supabase Auth)
-- =====================================================
CREATE TABLE IF NOT EXISTS users (
  id            UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  tenant_id     UUID REFERENCES tenants(id) ON DELETE CASCADE,
  email         VARCHAR(255) NOT NULL,
  full_name     VARCHAR(255),
  role          VARCHAR(20) DEFAULT 'user' CHECK (role IN ('admin', 'user', 'viewer')),
  is_active     BOOLEAN DEFAULT TRUE,
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_tenant ON users(tenant_id);

-- =====================================================
-- CLIENTS
-- =====================================================
CREATE TABLE IF NOT EXISTS clients (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name            VARCHAR(255) NOT NULL,
  email           VARCHAR(255) NOT NULL,
  phone_whatsapp  VARCHAR(30),
  company         VARCHAR(255),
  nif_cif         VARCHAR(20),
  address         TEXT,
  city            VARCHAR(100),
  postal_code     VARCHAR(10),
  country         VARCHAR(2) DEFAULT 'ES',
  custom_data     JSONB DEFAULT '{}'::JSONB,
  source          VARCHAR(50) DEFAULT 'manual',
  systeme_io_id   VARCHAR(100),
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_clients_tenant ON clients(tenant_id);
CREATE INDEX IF NOT EXISTS idx_clients_email ON clients(email);
CREATE UNIQUE INDEX IF NOT EXISTS idx_clients_tenant_email ON clients(tenant_id, email);
CREATE INDEX IF NOT EXISTS idx_clients_systeme ON clients(systeme_io_id) WHERE systeme_io_id IS NOT NULL;

-- =====================================================
-- PROJECTS
-- =====================================================
CREATE TABLE IF NOT EXISTS projects (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  client_id       UUID NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  name            VARCHAR(255) NOT NULL,
  description     TEXT,
  status          VARCHAR(20) DEFAULT 'draft'
                    CHECK (status IN ('draft', 'active', 'completed', 'cancelled')),
  total_amount    DECIMAL(12,2) DEFAULT 0,
  currency        VARCHAR(3) DEFAULT 'EUR',
  sections        JSONB DEFAULT '[]'::JSONB,
  source          VARCHAR(20) DEFAULT 'manual'
                    CHECK (source IN ('systeme_io', 'manual', 'email')),
  systeme_io_lead_id VARCHAR(100),
  notes           TEXT,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW()
);

-- sections JSONB structure:
-- [{ id, name, description, amount, due_date, status }]

CREATE INDEX IF NOT EXISTS idx_projects_tenant ON projects(tenant_id);
CREATE INDEX IF NOT EXISTS idx_projects_client ON projects(client_id);
CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status);
CREATE INDEX IF NOT EXISTS idx_projects_systeme ON projects(systeme_io_lead_id) WHERE systeme_io_lead_id IS NOT NULL;

-- =====================================================
-- INVOICE NUMBER SEQUENCES (per tenant per year)
-- =====================================================
CREATE TABLE IF NOT EXISTS invoice_sequences (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  type        VARCHAR(10) NOT NULL CHECK (type IN ('invoice', 'quote')),
  year        SMALLINT NOT NULL,
  last_number INTEGER DEFAULT 0,
  UNIQUE (tenant_id, type, year)
);

-- Function to get next invoice number atomically
CREATE OR REPLACE FUNCTION next_invoice_number(
  p_tenant_id UUID,
  p_type VARCHAR,
  p_year SMALLINT
) RETURNS INTEGER AS $$
DECLARE
  v_next INTEGER;
BEGIN
  INSERT INTO invoice_sequences (tenant_id, type, year, last_number)
  VALUES (p_tenant_id, p_type, p_year, 1)
  ON CONFLICT (tenant_id, type, year)
  DO UPDATE SET last_number = invoice_sequences.last_number + 1
  RETURNING last_number INTO v_next;
  RETURN v_next;
END;
$$ LANGUAGE plpgsql;

-- =====================================================
-- TEMPLATES
-- =====================================================
CREATE TABLE IF NOT EXISTS templates (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name          VARCHAR(255) NOT NULL,
  type          VARCHAR(20) NOT NULL CHECK (type IN ('invoice', 'quote')),
  html_content  TEXT,
  ycloud_id     VARCHAR(100),
  ycloud_name   VARCHAR(100),
  logo_url      VARCHAR(500),
  colors        JSONB DEFAULT '{}'::JSONB,
  variables     JSONB DEFAULT '[]'::JSONB,
  version       INTEGER DEFAULT 1,
  is_default    BOOLEAN DEFAULT FALSE,
  is_active     BOOLEAN DEFAULT TRUE,
  created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_templates_tenant ON templates(tenant_id);
CREATE INDEX IF NOT EXISTS idx_templates_type ON templates(type);

-- =====================================================
-- INVOICES (facturas y presupuestos)
-- =====================================================
CREATE TABLE IF NOT EXISTS invoices (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                 UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id                UUID REFERENCES projects(id) ON DELETE SET NULL,
  client_id                 UUID NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  invoice_number            VARCHAR(30) NOT NULL,
  type                      VARCHAR(10) NOT NULL CHECK (type IN ('invoice', 'quote')),
  status                    VARCHAR(20) DEFAULT 'draft'
                              CHECK (status IN (
                                'draft', 'sent', 'viewed', 'paid',
                                'partially_paid', 'refunded', 'overdue', 'cancelled'
                              )),
  -- Amounts
  subtotal                  DECIMAL(12,2) DEFAULT 0,
  tax_rate                  DECIMAL(5,2) DEFAULT 21.00,
  tax_amount                DECIMAL(12,2) DEFAULT 0,
  discount_amount           DECIMAL(12,2) DEFAULT 0,
  total                     DECIMAL(12,2) NOT NULL,
  currency                  VARCHAR(3) DEFAULT 'EUR',
  -- Line items
  items                     JSONB DEFAULT '[]'::JSONB,
  -- Metadata
  notes                     TEXT,
  terms                     TEXT,
  due_date                  DATE,
  template_id               UUID REFERENCES templates(id) ON DELETE SET NULL,
  pdf_url                   VARCHAR(500),
  pdf_storage_path          VARCHAR(500),
  -- Stripe
  stripe_payment_intent_id  VARCHAR(100),
  stripe_payment_link       VARCHAR(500),
  -- YCloud
  ycloud_template_name      VARCHAR(100),
  ycloud_message_id         VARCHAR(100),
  ycloud_status             VARCHAR(20) DEFAULT 'pending'
                              CHECK (ycloud_status IN ('pending', 'sent', 'delivered', 'read', 'failed')),
  -- Converted from quote
  converted_from_id         UUID REFERENCES invoices(id) ON DELETE SET NULL,
  -- Timestamps
  sent_at                   TIMESTAMPTZ,
  viewed_at                 TIMESTAMPTZ,
  paid_at                   TIMESTAMPTZ,
  created_at                TIMESTAMPTZ DEFAULT NOW(),
  updated_at                TIMESTAMPTZ DEFAULT NOW()
);

-- items JSONB structure:
-- [{ id, description, quantity, unit_price, tax_rate, subtotal }]

CREATE INDEX IF NOT EXISTS idx_invoices_tenant ON invoices(tenant_id);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status);
CREATE INDEX IF NOT EXISTS idx_invoices_client ON invoices(client_id);
CREATE INDEX IF NOT EXISTS idx_invoices_project ON invoices(project_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_number ON invoices(tenant_id, invoice_number);
CREATE INDEX IF NOT EXISTS idx_invoices_stripe ON invoices(stripe_payment_intent_id) WHERE stripe_payment_intent_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_invoices_created ON invoices(created_at DESC);

-- =====================================================
-- STRIPE EVENTS (audit trail)
-- =====================================================
CREATE TABLE IF NOT EXISTS stripe_events (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  stripe_event_id   VARCHAR(100) UNIQUE NOT NULL,
  event_type        VARCHAR(100) NOT NULL,
  invoice_id        UUID REFERENCES invoices(id) ON DELETE SET NULL,
  client_id         UUID REFERENCES clients(id) ON DELETE SET NULL,
  amount            DECIMAL(12,2),
  currency          VARCHAR(3),
  payload           JSONB NOT NULL,
  processed         BOOLEAN DEFAULT FALSE,
  processed_at      TIMESTAMPTZ,
  created_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stripe_events_tenant ON stripe_events(tenant_id);
CREATE INDEX IF NOT EXISTS idx_stripe_events_invoice ON stripe_events(invoice_id);
CREATE INDEX IF NOT EXISTS idx_stripe_events_type ON stripe_events(event_type);

-- =====================================================
-- WEBHOOK LOG
-- =====================================================
CREATE TABLE IF NOT EXISTS webhook_log (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID REFERENCES tenants(id) ON DELETE CASCADE,
  source          VARCHAR(20) NOT NULL CHECK (source IN ('stripe', 'systeme_io', 'ycloud')),
  webhook_type    VARCHAR(100),
  payload         JSONB NOT NULL,
  signature       VARCHAR(500),
  is_valid_sig    BOOLEAN,
  status          VARCHAR(20) DEFAULT 'pending'
                    CHECK (status IN ('pending', 'success', 'failed')),
  error_message   TEXT,
  retries         INTEGER DEFAULT 0,
  next_retry_at   TIMESTAMPTZ,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  processed_at    TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_webhook_log_tenant ON webhook_log(tenant_id);
CREATE INDEX IF NOT EXISTS idx_webhook_log_source ON webhook_log(source);
CREATE INDEX IF NOT EXISTS idx_webhook_log_status ON webhook_log(status);
CREATE INDEX IF NOT EXISTS idx_webhook_log_created ON webhook_log(created_at DESC);

-- =====================================================
-- AUDIT LOG
-- =====================================================
CREATE TABLE IF NOT EXISTS audit_log (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  action      VARCHAR(20) NOT NULL CHECK (action IN ('create', 'update', 'delete', 'view', 'send')),
  table_name  VARCHAR(50) NOT NULL,
  record_id   VARCHAR(100) NOT NULL,
  old_data    JSONB,
  new_data    JSONB,
  ip_address  INET,
  user_agent  TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_log_tenant ON audit_log(tenant_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_table_record ON audit_log(table_name, record_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_created ON audit_log(created_at DESC);

-- =====================================================
-- AUTO-UPDATE updated_at TRIGGER
-- =====================================================
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['tenants','users','clients','projects','invoices','templates']
  LOOP
    EXECUTE format(
      'DROP TRIGGER IF EXISTS trg_%s_updated_at ON %I;
       CREATE TRIGGER trg_%s_updated_at BEFORE UPDATE ON %I
       FOR EACH ROW EXECUTE FUNCTION update_updated_at();',
      t, t, t, t
    );
  END LOOP;
END $$;

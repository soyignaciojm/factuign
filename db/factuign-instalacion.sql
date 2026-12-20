-- factuIGN: instalación completa sobre una base de datos de Supabase vacía.
-- GENERADO por db/build-install-sql.js. No editar a mano: cambia las fuentes y vuelve a generar.
BEGIN;

-- ===== db/install/00_antes.sql =====
-- Extensiones que usa el programa.
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS vector;

-- ===== 20260620000001_initial_schema.sql =====
-- =====================================================
-- factuIGN — Initial Schema Migration
-- Applies to: Supabase (PostgreSQL)
-- =====================================================

-- Enable UUID extension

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

-- ===== 20260620000002_rls_policies.sql =====
-- =====================================================
-- factuIGN — Row Level Security Policies
-- =====================================================

-- Enable RLS on all tables
ALTER TABLE tenants        ENABLE ROW LEVEL SECURITY;
ALTER TABLE users          ENABLE ROW LEVEL SECURITY;
ALTER TABLE clients        ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects       ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices       ENABLE ROW LEVEL SECURITY;
ALTER TABLE templates      ENABLE ROW LEVEL SECURITY;
ALTER TABLE stripe_events  ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_log    ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log      ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_sequences ENABLE ROW LEVEL SECURITY;

-- Helper function: get the tenant_id of the current user
CREATE OR REPLACE FUNCTION current_tenant_id() RETURNS UUID AS $$
  SELECT tenant_id FROM users WHERE id = auth.uid()
$$ LANGUAGE SQL STABLE SECURITY DEFINER;

-- Helper function: get the role of the current user
CREATE OR REPLACE FUNCTION current_user_role() RETURNS TEXT AS $$
  SELECT role FROM users WHERE id = auth.uid()
$$ LANGUAGE SQL STABLE SECURITY DEFINER;

-- =====================================================
-- TENANTS — user can only see their own tenant
-- =====================================================
DROP POLICY IF EXISTS "tenant_select" ON tenants;
DROP POLICY IF EXISTS "tenant_select" ON tenants;
CREATE POLICY "tenant_select" ON tenants FOR SELECT
  USING (id = current_tenant_id());

DROP POLICY IF EXISTS "tenant_update" ON tenants;
DROP POLICY IF EXISTS "tenant_update" ON tenants;
CREATE POLICY "tenant_update" ON tenants FOR UPDATE
  USING (id = current_tenant_id() AND current_user_role() = 'admin');

-- =====================================================
-- USERS
-- =====================================================
DROP POLICY IF EXISTS "users_select" ON users;
DROP POLICY IF EXISTS "users_select" ON users;
CREATE POLICY "users_select" ON users FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "users_update_self" ON users;
DROP POLICY IF EXISTS "users_update_self" ON users;
CREATE POLICY "users_update_self" ON users FOR UPDATE
  USING (id = auth.uid());

DROP POLICY IF EXISTS "users_admin_all" ON users;
DROP POLICY IF EXISTS "users_admin_all" ON users;
CREATE POLICY "users_admin_all" ON users FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() = 'admin');

-- =====================================================
-- CLIENTS
-- =====================================================
DROP POLICY IF EXISTS "clients_select" ON clients;
DROP POLICY IF EXISTS "clients_select" ON clients;
CREATE POLICY "clients_select" ON clients FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "clients_insert" ON clients;
DROP POLICY IF EXISTS "clients_insert" ON clients;
CREATE POLICY "clients_insert" ON clients FOR INSERT
  WITH CHECK (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user'));

DROP POLICY IF EXISTS "clients_update" ON clients;
DROP POLICY IF EXISTS "clients_update" ON clients;
CREATE POLICY "clients_update" ON clients FOR UPDATE
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user'));

DROP POLICY IF EXISTS "clients_delete" ON clients;
DROP POLICY IF EXISTS "clients_delete" ON clients;
CREATE POLICY "clients_delete" ON clients FOR DELETE
  USING (tenant_id = current_tenant_id() AND current_user_role() = 'admin');

-- =====================================================
-- PROJECTS
-- =====================================================
DROP POLICY IF EXISTS "projects_select" ON projects;
DROP POLICY IF EXISTS "projects_select" ON projects;
CREATE POLICY "projects_select" ON projects FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "projects_insert" ON projects;
DROP POLICY IF EXISTS "projects_insert" ON projects;
CREATE POLICY "projects_insert" ON projects FOR INSERT
  WITH CHECK (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user'));

DROP POLICY IF EXISTS "projects_update" ON projects;
DROP POLICY IF EXISTS "projects_update" ON projects;
CREATE POLICY "projects_update" ON projects FOR UPDATE
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user'));

DROP POLICY IF EXISTS "projects_delete" ON projects;
DROP POLICY IF EXISTS "projects_delete" ON projects;
CREATE POLICY "projects_delete" ON projects FOR DELETE
  USING (tenant_id = current_tenant_id() AND current_user_role() = 'admin');

-- =====================================================
-- INVOICES
-- =====================================================
DROP POLICY IF EXISTS "invoices_select" ON invoices;
DROP POLICY IF EXISTS "invoices_select" ON invoices;
CREATE POLICY "invoices_select" ON invoices FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "invoices_insert" ON invoices;
DROP POLICY IF EXISTS "invoices_insert" ON invoices;
CREATE POLICY "invoices_insert" ON invoices FOR INSERT
  WITH CHECK (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user'));

DROP POLICY IF EXISTS "invoices_update" ON invoices;
DROP POLICY IF EXISTS "invoices_update" ON invoices;
CREATE POLICY "invoices_update" ON invoices FOR UPDATE
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user'));

DROP POLICY IF EXISTS "invoices_delete" ON invoices;
DROP POLICY IF EXISTS "invoices_delete" ON invoices;
CREATE POLICY "invoices_delete" ON invoices FOR DELETE
  USING (tenant_id = current_tenant_id() AND current_user_role() = 'admin');

-- =====================================================
-- TEMPLATES
-- =====================================================
DROP POLICY IF EXISTS "templates_all" ON templates;
DROP POLICY IF EXISTS "templates_all" ON templates;
CREATE POLICY "templates_all" ON templates FOR ALL
  USING (tenant_id = current_tenant_id());

-- =====================================================
-- STRIPE EVENTS, WEBHOOK LOG, AUDIT LOG — read only for users
-- =====================================================
DROP POLICY IF EXISTS "stripe_events_select" ON stripe_events;
DROP POLICY IF EXISTS "stripe_events_select" ON stripe_events;
CREATE POLICY "stripe_events_select" ON stripe_events FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "webhook_log_select" ON webhook_log;
DROP POLICY IF EXISTS "webhook_log_select" ON webhook_log;
CREATE POLICY "webhook_log_select" ON webhook_log FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "audit_log_select" ON audit_log;
DROP POLICY IF EXISTS "audit_log_select" ON audit_log;
CREATE POLICY "audit_log_select" ON audit_log FOR SELECT
  USING (tenant_id = current_tenant_id() AND current_user_role() = 'admin');

-- =====================================================
-- INVOICE SEQUENCES — backend only (service_role bypasses RLS)
-- =====================================================
DROP POLICY IF EXISTS "invoice_sequences_all" ON invoice_sequences;
DROP POLICY IF EXISTS "invoice_sequences_all" ON invoice_sequences;
CREATE POLICY "invoice_sequences_all" ON invoice_sequences FOR ALL
  USING (tenant_id = current_tenant_id());

-- ===== 20260621000004_control_plane.sql =====
-- =====================================================
-- factuIGN — Control Plane Tables
-- Gestiona instancias, licencias y suscripciones
-- =====================================================

CREATE TABLE IF NOT EXISTS cp_instances (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name              VARCHAR(255) NOT NULL,          -- nombre del negocio cliente
  owner_email       VARCHAR(255) NOT NULL,           -- email del contacto
  app_url           VARCHAR(500),                    -- URL de la instancia
  tenant_id         UUID,                            -- tenant_id en esa instancia
  plan              VARCHAR(50) DEFAULT 'starter'
                      CHECK (plan IN ('starter','professional','enterprise')),
  status            VARCHAR(20) DEFAULT 'active'
                      CHECK (status IN ('active','suspended','cancelled','trial')),
  stripe_customer_id       VARCHAR(100),
  stripe_subscription_id   VARCHAR(100),
  stripe_subscription_status VARCHAR(50),
  license_key       TEXT,                            -- JWT firmado RS256
  license_issued_at TIMESTAMPTZ,
  license_valid_until TIMESTAMPTZ,
  trial_ends_at     TIMESTAMPTZ,
  notes             TEXT,
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cp_instances_email  ON cp_instances(owner_email);
CREATE INDEX IF NOT EXISTS idx_cp_instances_stripe ON cp_instances(stripe_subscription_id) WHERE stripe_subscription_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cp_instances_status ON cp_instances(status);

CREATE TABLE IF NOT EXISTS cp_license_verifications (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id UUID NOT NULL REFERENCES cp_instances(id) ON DELETE CASCADE,
  verified_at TIMESTAMPTZ DEFAULT NOW(),
  ip_address  INET,
  status      VARCHAR(20) DEFAULT 'valid'
);

CREATE TABLE IF NOT EXISTS cp_stripe_events (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stripe_event_id VARCHAR(100) UNIQUE NOT NULL,
  event_type      VARCHAR(100) NOT NULL,
  instance_id     UUID REFERENCES cp_instances(id),
  payload         JSONB NOT NULL,
  processed       BOOLEAN DEFAULT FALSE,
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

-- ===== 20260623000005_pdf_template.sql =====
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS pdf_template TEXT;

-- ===== 20260623000006_payment_link.sql =====
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS payment_link TEXT;

-- ===== 20260623000007_design_reports.sql =====
-- Design Reports: AI-generated cost estimation reports from meeting transcriptions
CREATE TABLE IF NOT EXISTS design_reports (
  id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  client_id            UUID        REFERENCES clients(id) ON DELETE SET NULL,
  project_id           UUID        REFERENCES projects(id) ON DELETE SET NULL,
  transcription        TEXT        NOT NULL,

  -- AI analysis output
  ai_summary           TEXT,
  ai_scope             TEXT,
  ai_deliverables      JSONB       NOT NULL DEFAULT '[]',
  ai_complexity        TEXT        CHECK (ai_complexity IN ('low','medium','high')),
  ai_complexity_reason TEXT,
  estimated_hours      NUMERIC(10,2),
  work_sections        JSONB       NOT NULL DEFAULT '[]',

  -- Cost calculation
  hourly_rate          NUMERIC(10,2),
  estimated_cost       NUMERIC(10,2),

  -- Lifecycle
  status               TEXT        NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','saved','converted')),
  converted_quote_id   UUID        REFERENCES invoices(id) ON DELETE SET NULL,

  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- RLS: tenants only see their own reports
ALTER TABLE design_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS design_reports_tenant ON design_reports;
CREATE POLICY design_reports_tenant ON design_reports
  USING (tenant_id = current_tenant_id());

CREATE INDEX IF NOT EXISTS idx_design_reports_tenant ON design_reports(tenant_id);
CREATE INDEX IF NOT EXISTS idx_design_reports_client ON design_reports(client_id);

-- ===== 20260623000008_security_hardening.sql =====
-- =====================================================
-- SECURITY HARDENING — habilitar RLS en tablas que lo tenían desactivado
-- y revocar acceso anónimo a tablas sensibles
-- =====================================================

-- ── Control-plane tables (004_control_plane.sql no tenía RLS) ──
-- Estas tablas son solo para el backend (service_role bypasa RLS).
-- Sin políticas = ningún usuario autenticado/anon puede leerlas.

ALTER TABLE IF EXISTS cp_instances              ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS cp_license_verifications  ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS cp_stripe_events          ENABLE ROW LEVEL SECURITY;

-- Sin políticas explícitas: deny-all para anon y authenticated.
-- El backend usa SUPABASE_SERVICE_KEY que bypasa RLS → sigue funcionando.

-- ── design_reports (007_design_reports.sql — por si no estaba aplicado) ──
ALTER TABLE IF EXISTS design_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS design_reports_tenant ON design_reports;
DROP POLICY IF EXISTS design_reports_tenant ON design_reports;
CREATE POLICY design_reports_tenant ON design_reports
  USING (tenant_id = current_tenant_id());

-- ── Revocar acceso anon a todas las tablas del negocio ──────────
-- El backend usa service_role; la app web usa JWT autenticado.
-- La clave anon NO debe tener acceso directo a ninguna tabla.

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;

-- Re-grant solo lo mínimo para que las funciones RPC públicas funcionen
-- (nada de acceso directo a tablas)
GRANT USAGE ON SCHEMA public TO anon;

-- ── Revocar acceso authenticated a tablas de control-plane ──────
REVOKE ALL ON cp_instances             FROM authenticated;
REVOKE ALL ON cp_license_verifications FROM authenticated;
REVOKE ALL ON cp_stripe_events         FROM authenticated;

-- ── Asegurar que webhook_log y audit_log no son escribibles por usuarios ──
DROP POLICY IF EXISTS "webhook_log_insert" ON webhook_log;
DROP POLICY IF EXISTS "audit_log_insert"   ON audit_log;
-- Solo service_role puede insertar en estos logs (ya funciona por bypass).

-- ── Re-verificar que todas las tablas de negocio tienen RLS ─────
ALTER TABLE IF EXISTS tenants           ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS users             ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS clients           ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS projects          ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS invoices          ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS templates         ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS stripe_events     ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS webhook_log       ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS audit_log         ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS invoice_sequences ENABLE ROW LEVEL SECURITY;

-- ===== 20260625000009_credit_note.sql =====
-- Ampliar tipo en invoice_sequences para soportar facturas rectificativas
ALTER TABLE invoice_sequences DROP CONSTRAINT IF EXISTS invoice_sequences_type_check;
ALTER TABLE invoice_sequences ADD CONSTRAINT invoice_sequences_type_check
  CHECK (type IN ('invoice', 'quote', 'credit_note'));

-- Añadir prefijo de rectificativas al perfil del tenant (por defecto 'R')
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS credit_note_prefix VARCHAR(10) DEFAULT 'R';

-- ===== 20260704000010_whatsapp_inbox.sql =====
-- =====================================================
-- WHATSAPP INBOX — reconciliación de schema
-- Estas tablas ya existían en producción (creadas a mano en Supabase);
-- este archivo las versiona con IF NOT EXISTS para no perder datos.
-- =====================================================

-- Rol 'agent' (agente de venta/soporte del CRM) — ver apps/instance/src/modules/auth/types.ts
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('admin', 'user', 'viewer', 'agent'));

CREATE TABLE IF NOT EXISTS whatsapp_conversations (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  client_id         UUID REFERENCES clients(id) ON DELETE SET NULL,
  phone             VARCHAR(30) NOT NULL,
  last_message      TEXT,
  last_message_at   TIMESTAMPTZ,
  unread_count      INT NOT NULL DEFAULT 0,
  ai_agent_enabled  BOOLEAN NOT NULL DEFAULT false,
  created_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_wa_conv_tenant_phone ON whatsapp_conversations(tenant_id, phone);
CREATE INDEX IF NOT EXISTS idx_wa_conv_client ON whatsapp_conversations(client_id) WHERE client_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS whatsapp_messages (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  conversation_id    UUID NOT NULL REFERENCES whatsapp_conversations(id) ON DELETE CASCADE,
  client_id          UUID REFERENCES clients(id) ON DELETE SET NULL,
  direction          VARCHAR(10) NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  content            TEXT,
  template_name      VARCHAR(255),
  message_type       VARCHAR(20) NOT NULL DEFAULT 'text',
  status             VARCHAR(20) NOT NULL DEFAULT 'sent',
  ycloud_message_id  VARCHAR(255),
  media_url          TEXT,
  media_mime_type    VARCHAR(100),
  created_at         TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wa_msg_conv ON whatsapp_messages(conversation_id);
CREATE INDEX IF NOT EXISTS idx_wa_msg_ycloud_id ON whatsapp_messages(ycloud_message_id) WHERE ycloud_message_id IS NOT NULL;

-- =====================================================
-- Añadir columnas de medios si las tablas ya existían sin ellas
-- =====================================================
ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS media_url TEXT;
ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS media_mime_type VARCHAR(100);

-- =====================================================
-- RLS (mismo patrón que db/migrations/002_rls_policies.sql)
-- =====================================================
ALTER TABLE whatsapp_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_messages      ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "wa_conversations_select" ON whatsapp_conversations;
DROP POLICY IF EXISTS "wa_conversations_select" ON whatsapp_conversations;
CREATE POLICY "wa_conversations_select" ON whatsapp_conversations FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "wa_conversations_insert" ON whatsapp_conversations;
DROP POLICY IF EXISTS "wa_conversations_insert" ON whatsapp_conversations;
CREATE POLICY "wa_conversations_insert" ON whatsapp_conversations FOR INSERT
  WITH CHECK (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

DROP POLICY IF EXISTS "wa_conversations_update" ON whatsapp_conversations;
DROP POLICY IF EXISTS "wa_conversations_update" ON whatsapp_conversations;
CREATE POLICY "wa_conversations_update" ON whatsapp_conversations FOR UPDATE
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

DROP POLICY IF EXISTS "wa_conversations_delete" ON whatsapp_conversations;
DROP POLICY IF EXISTS "wa_conversations_delete" ON whatsapp_conversations;
CREATE POLICY "wa_conversations_delete" ON whatsapp_conversations FOR DELETE
  USING (tenant_id = current_tenant_id() AND current_user_role() = 'admin');

DROP POLICY IF EXISTS "wa_messages_select" ON whatsapp_messages;
DROP POLICY IF EXISTS "wa_messages_select" ON whatsapp_messages;
CREATE POLICY "wa_messages_select" ON whatsapp_messages FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "wa_messages_insert" ON whatsapp_messages;
DROP POLICY IF EXISTS "wa_messages_insert" ON whatsapp_messages;
CREATE POLICY "wa_messages_insert" ON whatsapp_messages FOR INSERT
  WITH CHECK (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

DROP POLICY IF EXISTS "wa_messages_update" ON whatsapp_messages;
DROP POLICY IF EXISTS "wa_messages_update" ON whatsapp_messages;
CREATE POLICY "wa_messages_update" ON whatsapp_messages FOR UPDATE
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

-- ===== 20260704000011_crm_contacts.sql =====
-- =====================================================
-- CRM — Contactos: notas + tags sobre la tabla clients existente
-- =====================================================

ALTER TABLE clients ADD COLUMN IF NOT EXISTS notes TEXT;

CREATE TABLE IF NOT EXISTS crm_tags (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        VARCHAR(50) NOT NULL,
  color       VARCHAR(20) DEFAULT '#6366f1',
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(tenant_id, name)
);

CREATE TABLE IF NOT EXISTS crm_client_tags (
  client_id  UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  tag_id     UUID NOT NULL REFERENCES crm_tags(id) ON DELETE CASCADE,
  PRIMARY KEY (client_id, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_crm_tags_tenant ON crm_tags(tenant_id);
CREATE INDEX IF NOT EXISTS idx_crm_client_tags_tag ON crm_client_tags(tag_id);

-- =====================================================
-- RLS
-- =====================================================
ALTER TABLE crm_tags        ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_client_tags ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "crm_tags_select" ON crm_tags;
DROP POLICY IF EXISTS "crm_tags_select" ON crm_tags;
CREATE POLICY "crm_tags_select" ON crm_tags FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "crm_tags_write" ON crm_tags;
DROP POLICY IF EXISTS "crm_tags_write" ON crm_tags;
CREATE POLICY "crm_tags_write" ON crm_tags FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

DROP POLICY IF EXISTS "crm_client_tags_select" ON crm_client_tags;
DROP POLICY IF EXISTS "crm_client_tags_select" ON crm_client_tags;
CREATE POLICY "crm_client_tags_select" ON crm_client_tags FOR SELECT
  USING (EXISTS (SELECT 1 FROM clients c WHERE c.id = client_id AND c.tenant_id = current_tenant_id()));

DROP POLICY IF EXISTS "crm_client_tags_write" ON crm_client_tags;
DROP POLICY IF EXISTS "crm_client_tags_write" ON crm_client_tags;
CREATE POLICY "crm_client_tags_write" ON crm_client_tags FOR ALL
  USING (
    EXISTS (SELECT 1 FROM clients c WHERE c.id = client_id AND c.tenant_id = current_tenant_id())
    AND current_user_role() IN ('admin', 'user', 'agent')
  );

-- ===== 20260704000012_crm_pipelines.sql =====
-- =====================================================
-- CRM — Pipelines / Deals (Kanban de ventas)
-- =====================================================

CREATE TABLE IF NOT EXISTS crm_pipelines (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        VARCHAR(100) NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS crm_pipeline_stages (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pipeline_id  UUID NOT NULL REFERENCES crm_pipelines(id) ON DELETE CASCADE,
  name         VARCHAR(100) NOT NULL,
  position     INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS crm_deals (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  pipeline_id      UUID NOT NULL REFERENCES crm_pipelines(id) ON DELETE CASCADE,
  stage_id         UUID NOT NULL REFERENCES crm_pipeline_stages(id) ON DELETE RESTRICT,
  client_id        UUID REFERENCES clients(id) ON DELETE SET NULL,
  conversation_id  UUID REFERENCES whatsapp_conversations(id) ON DELETE SET NULL,
  title            VARCHAR(255) NOT NULL,
  amount           NUMERIC(12,2) DEFAULT 0,
  currency         VARCHAR(3) DEFAULT 'EUR',
  status           VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'won', 'lost')),
  assigned_to      UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  updated_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_crm_pipeline_stages_pipeline ON crm_pipeline_stages(pipeline_id);
CREATE INDEX IF NOT EXISTS idx_crm_deals_tenant ON crm_deals(tenant_id);
CREATE INDEX IF NOT EXISTS idx_crm_deals_stage ON crm_deals(stage_id);
CREATE INDEX IF NOT EXISTS idx_crm_deals_client ON crm_deals(client_id) WHERE client_id IS NOT NULL;

-- =====================================================
-- RLS
-- =====================================================
ALTER TABLE crm_pipelines        ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_pipeline_stages  ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_deals            ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "crm_pipelines_select" ON crm_pipelines;
DROP POLICY IF EXISTS "crm_pipelines_select" ON crm_pipelines;
CREATE POLICY "crm_pipelines_select" ON crm_pipelines FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "crm_pipelines_write" ON crm_pipelines;
DROP POLICY IF EXISTS "crm_pipelines_write" ON crm_pipelines;
CREATE POLICY "crm_pipelines_write" ON crm_pipelines FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user'));

DROP POLICY IF EXISTS "crm_pipeline_stages_select" ON crm_pipeline_stages;
DROP POLICY IF EXISTS "crm_pipeline_stages_select" ON crm_pipeline_stages;
CREATE POLICY "crm_pipeline_stages_select" ON crm_pipeline_stages FOR SELECT
  USING (EXISTS (SELECT 1 FROM crm_pipelines p WHERE p.id = pipeline_id AND p.tenant_id = current_tenant_id()));

DROP POLICY IF EXISTS "crm_pipeline_stages_write" ON crm_pipeline_stages;
DROP POLICY IF EXISTS "crm_pipeline_stages_write" ON crm_pipeline_stages;
CREATE POLICY "crm_pipeline_stages_write" ON crm_pipeline_stages FOR ALL
  USING (
    EXISTS (SELECT 1 FROM crm_pipelines p WHERE p.id = pipeline_id AND p.tenant_id = current_tenant_id())
    AND current_user_role() IN ('admin', 'user')
  );

DROP POLICY IF EXISTS "crm_deals_select" ON crm_deals;
DROP POLICY IF EXISTS "crm_deals_select" ON crm_deals;
CREATE POLICY "crm_deals_select" ON crm_deals FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "crm_deals_write" ON crm_deals;
DROP POLICY IF EXISTS "crm_deals_write" ON crm_deals;
CREATE POLICY "crm_deals_write" ON crm_deals FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

-- ===== 20260704000013_crm_automations.sql =====
-- =====================================================
-- CRM — Motor de automatizaciones (puerto de wacrm 006/007,
-- adaptado a single-tenant: tenant_id en vez de account_id)
-- =====================================================

CREATE TABLE IF NOT EXISTS automations (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name              TEXT NOT NULL,
  description       TEXT,
  trigger_type      TEXT NOT NULL,
  trigger_config    JSONB NOT NULL DEFAULT '{}'::JSONB,
  is_active         BOOLEAN NOT NULL DEFAULT false,
  execution_count   INT NOT NULL DEFAULT 0,
  last_executed_at  TIMESTAMPTZ,
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_automations_tenant ON automations(tenant_id);
-- Hot path del engine: buscar automatizaciones activas por trigger_type.
CREATE INDEX IF NOT EXISTS idx_automations_active_trigger ON automations(trigger_type) WHERE is_active = true;

CREATE TABLE IF NOT EXISTS automation_steps (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  automation_id    UUID NOT NULL REFERENCES automations(id) ON DELETE CASCADE,
  parent_step_id   UUID REFERENCES automation_steps(id) ON DELETE CASCADE,
  branch           TEXT CHECK (branch IN ('yes', 'no')),
  step_type        TEXT NOT NULL,
  step_config      JSONB NOT NULL DEFAULT '{}'::JSONB,
  position         INT NOT NULL,
  created_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_automation_steps_automation ON automation_steps(automation_id, position);
CREATE INDEX IF NOT EXISTS idx_automation_steps_parent ON automation_steps(parent_step_id) WHERE parent_step_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS automation_logs (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  automation_id    UUID NOT NULL REFERENCES automations(id) ON DELETE CASCADE,
  tenant_id        UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  contact_id       UUID REFERENCES clients(id) ON DELETE SET NULL,
  trigger_event    TEXT NOT NULL,
  steps_executed   JSONB NOT NULL DEFAULT '[]'::JSONB,
  status           TEXT NOT NULL CHECK (status IN ('success', 'partial', 'failed')),
  error_message    TEXT,
  created_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_automation_logs_automation ON automation_logs(automation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_automation_logs_tenant ON automation_logs(tenant_id);

CREATE TABLE IF NOT EXISTS automation_pending_executions (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  automation_id       UUID NOT NULL REFERENCES automations(id) ON DELETE CASCADE,
  tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  contact_id          UUID REFERENCES clients(id) ON DELETE SET NULL,
  log_id              UUID REFERENCES automation_logs(id) ON DELETE CASCADE,
  parent_step_id      UUID REFERENCES automation_steps(id) ON DELETE SET NULL,
  branch              TEXT CHECK (branch IN ('yes', 'no')),
  next_step_position  INT NOT NULL,
  context             JSONB NOT NULL DEFAULT '{}'::JSONB,
  status              TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'done', 'failed')),
  run_at              TIMESTAMPTZ NOT NULL,
  created_at          TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pending_run_at ON automation_pending_executions(run_at) WHERE status = 'pending';

-- Contador atómico (puerto de wacrm 007) — evita race condition read-modify-write
-- cuando la misma automatización dispara para dos contactos a la vez.
CREATE OR REPLACE FUNCTION increment_automation_execution_count(p_automation_id UUID)
RETURNS VOID AS $$
  UPDATE automations
  SET execution_count = execution_count + 1, last_executed_at = NOW()
  WHERE id = p_automation_id
$$ LANGUAGE SQL SECURITY DEFINER;

REVOKE ALL ON FUNCTION increment_automation_execution_count(UUID) FROM PUBLIC;

-- =====================================================
-- RLS
-- =====================================================
ALTER TABLE automations                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_steps               ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_logs                ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_pending_executions  ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "automations_select" ON automations;
DROP POLICY IF EXISTS "automations_select" ON automations;
CREATE POLICY "automations_select" ON automations FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "automations_write" ON automations;
DROP POLICY IF EXISTS "automations_write" ON automations;
CREATE POLICY "automations_write" ON automations FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

DROP POLICY IF EXISTS "automation_steps_select" ON automation_steps;
DROP POLICY IF EXISTS "automation_steps_select" ON automation_steps;
CREATE POLICY "automation_steps_select" ON automation_steps FOR SELECT
  USING (EXISTS (SELECT 1 FROM automations a WHERE a.id = automation_id AND a.tenant_id = current_tenant_id()));

DROP POLICY IF EXISTS "automation_steps_write" ON automation_steps;
DROP POLICY IF EXISTS "automation_steps_write" ON automation_steps;
CREATE POLICY "automation_steps_write" ON automation_steps FOR ALL
  USING (
    EXISTS (SELECT 1 FROM automations a WHERE a.id = automation_id AND a.tenant_id = current_tenant_id())
    AND current_user_role() IN ('admin', 'user', 'agent')
  );

-- automation_logs: solo lectura para el cliente; el motor escribe con SUPABASE_ADMIN (bypass RLS).
DROP POLICY IF EXISTS "automation_logs_select" ON automation_logs;
DROP POLICY IF EXISTS "automation_logs_select" ON automation_logs;
CREATE POLICY "automation_logs_select" ON automation_logs FOR SELECT
  USING (tenant_id = current_tenant_id());

-- automation_pending_executions: sin políticas de cliente, solo SUPABASE_ADMIN (igual que wacrm).

-- ===== 20260705000014_crm_broadcasts.sql =====
-- =====================================================
-- CRM — Broadcasts (envío masivo con plantillas + tracking)
-- Puerto de wacrm 001/003/005 (contadores incrementales forward-only)
-- =====================================================

CREATE TABLE IF NOT EXISTS broadcasts (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name                TEXT NOT NULL,
  template_name       TEXT NOT NULL,
  template_language   TEXT NOT NULL DEFAULT 'es_ES',
  template_variables  JSONB,
  audience_filter     JSONB,
  scheduled_at        TIMESTAMPTZ, -- reservado, sin disparador (paridad con wacrm — dead schema allí también)
  status              TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'sending', 'sent', 'failed')),
  total_recipients    INT DEFAULT 0,
  sent_count          INT DEFAULT 0,
  delivered_count     INT DEFAULT 0,
  read_count          INT DEFAULT 0,
  replied_count       INT DEFAULT 0,
  failed_count        INT DEFAULT 0,
  created_at          TIMESTAMPTZ DEFAULT NOW(),
  updated_at          TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_broadcasts_tenant ON broadcasts(tenant_id);

CREATE TABLE IF NOT EXISTS broadcast_recipients (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  broadcast_id         UUID NOT NULL REFERENCES broadcasts(id) ON DELETE CASCADE,
  client_id            UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  status               TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'delivered', 'read', 'replied', 'failed')),
  whatsapp_message_id  TEXT,
  sent_at              TIMESTAMPTZ,
  delivered_at         TIMESTAMPTZ,
  read_at              TIMESTAMPTZ,
  replied_at           TIMESTAMPTZ,
  error_message        TEXT,
  created_at           TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_broadcast_recipients_wamid
  ON broadcast_recipients(whatsapp_message_id) WHERE whatsapp_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_broadcast_recipients_broadcast_status ON broadcast_recipients(broadcast_id, status);

-- =====================================================
-- Trigger de contadores incrementales (escalera forward-only)
-- =====================================================
CREATE OR REPLACE FUNCTION _bcast_bump(bid UUID, col TEXT, delta INT)
RETURNS VOID AS $$
BEGIN
  EXECUTE format(
    'UPDATE broadcasts SET %I = GREATEST(0, %I + $1), updated_at = NOW() WHERE id = $2',
    col, col
  ) USING delta, bid;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION _bcast_cols_for_status(s TEXT)
RETURNS TEXT[] AS $$
BEGIN
  IF s = 'pending'   THEN RETURN ARRAY[]::TEXT[]; END IF;
  IF s = 'sent'      THEN RETURN ARRAY['sent_count']; END IF;
  IF s = 'delivered' THEN RETURN ARRAY['sent_count', 'delivered_count']; END IF;
  IF s = 'read'      THEN RETURN ARRAY['sent_count', 'delivered_count', 'read_count']; END IF;
  IF s = 'replied'   THEN RETURN ARRAY['sent_count', 'delivered_count', 'read_count', 'replied_count']; END IF;
  IF s = 'failed'    THEN RETURN ARRAY['failed_count']; END IF;
  RETURN ARRAY[]::TEXT[];
END;
$$ LANGUAGE plpgsql IMMUTABLE;

CREATE OR REPLACE FUNCTION broadcast_recipient_aggregate_trigger()
RETURNS TRIGGER AS $$
DECLARE
  old_cols TEXT[];
  new_cols TEXT[];
  c TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    new_cols := _bcast_cols_for_status(NEW.status);
    FOREACH c IN ARRAY new_cols LOOP
      PERFORM _bcast_bump(NEW.broadcast_id, c, 1);
    END LOOP;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    old_cols := _bcast_cols_for_status(OLD.status);
    FOREACH c IN ARRAY old_cols LOOP
      PERFORM _bcast_bump(OLD.broadcast_id, c, -1);
    END LOOP;
    RETURN OLD;
  END IF;

  IF OLD.status IS DISTINCT FROM NEW.status THEN
    old_cols := _bcast_cols_for_status(OLD.status);
    new_cols := _bcast_cols_for_status(NEW.status);
    FOREACH c IN ARRAY old_cols LOOP
      PERFORM _bcast_bump(NEW.broadcast_id, c, -1);
    END LOOP;
    FOREACH c IN ARRAY new_cols LOOP
      PERFORM _bcast_bump(NEW.broadcast_id, c, 1);
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS broadcast_recipients_aggregate ON broadcast_recipients;
DROP TRIGGER IF EXISTS broadcast_recipients_aggregate ON broadcast_recipients;
CREATE TRIGGER broadcast_recipients_aggregate
AFTER INSERT OR UPDATE OR DELETE ON broadcast_recipients
FOR EACH ROW EXECUTE FUNCTION broadcast_recipient_aggregate_trigger();

-- Red de seguridad: recalcular desde cero si los contadores derivan.
CREATE OR REPLACE FUNCTION recompute_broadcast_counts(bid UUID)
RETURNS VOID AS $$
BEGIN
  UPDATE broadcasts b SET
    sent_count      = agg.sent_count,
    delivered_count = agg.delivered_count,
    read_count      = agg.read_count,
    replied_count   = agg.replied_count,
    failed_count    = agg.failed_count,
    updated_at      = NOW()
  FROM (
    SELECT
      COUNT(*) FILTER (WHERE status IN ('sent', 'delivered', 'read', 'replied')) AS sent_count,
      COUNT(*) FILTER (WHERE status IN ('delivered', 'read', 'replied'))         AS delivered_count,
      COUNT(*) FILTER (WHERE status IN ('read', 'replied'))                     AS read_count,
      COUNT(*) FILTER (WHERE status = 'replied')                                AS replied_count,
      COUNT(*) FILTER (WHERE status = 'failed')                                 AS failed_count
    FROM broadcast_recipients WHERE broadcast_id = bid
  ) agg
  WHERE b.id = bid;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- =====================================================
-- RLS
-- =====================================================
ALTER TABLE broadcasts           ENABLE ROW LEVEL SECURITY;
ALTER TABLE broadcast_recipients ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "broadcasts_select" ON broadcasts;
DROP POLICY IF EXISTS "broadcasts_select" ON broadcasts;
CREATE POLICY "broadcasts_select" ON broadcasts FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "broadcasts_write" ON broadcasts;
DROP POLICY IF EXISTS "broadcasts_write" ON broadcasts;
CREATE POLICY "broadcasts_write" ON broadcasts FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

DROP POLICY IF EXISTS "broadcast_recipients_select" ON broadcast_recipients;
DROP POLICY IF EXISTS "broadcast_recipients_select" ON broadcast_recipients;
CREATE POLICY "broadcast_recipients_select" ON broadcast_recipients FOR SELECT
  USING (EXISTS (SELECT 1 FROM broadcasts b WHERE b.id = broadcast_id AND b.tenant_id = current_tenant_id()));

-- Sin política de escritura de cliente: los recipients los gestiona SUPABASE_ADMIN (motor de envío + webhooks).

-- ===== 20260705000015_crm_flows.sql =====
-- =====================================================
-- CRM — Flows visuales (chatbot con estado)
-- Puerto de wacrm 010_flows.sql + 012_flows_increment_counter.sql
-- =====================================================

ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS interactive_reply_id TEXT;

CREATE TABLE IF NOT EXISTS flows (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name              TEXT NOT NULL,
  description       TEXT,
  status            TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'archived')),
  trigger_type      TEXT CHECK (trigger_type IN ('keyword', 'first_inbound_message', 'manual')),
  trigger_config    JSONB DEFAULT '{}'::JSONB,
  entry_node_id     TEXT, -- node_key, sin FK (string estable, no UUID)
  fallback_policy   JSONB NOT NULL DEFAULT '{"on_unknown_reply":"reprompt","max_reprompts":2,"on_timeout_hours":24,"on_exhaust":"handoff"}'::JSONB,
  execution_count   INT DEFAULT 0,
  last_executed_at  TIMESTAMPTZ,
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_flows_active_trigger ON flows(tenant_id, trigger_type) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS flow_nodes (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_id      UUID NOT NULL REFERENCES flows(id) ON DELETE CASCADE,
  node_key     TEXT NOT NULL,
  node_type    TEXT NOT NULL CHECK (node_type IN ('start', 'send_buttons', 'send_list', 'send_message', 'send_media', 'collect_input', 'condition', 'set_tag', 'handoff', 'end')),
  config       JSONB DEFAULT '{}'::JSONB, -- las aristas viven aquí (next_node_key / true_next / false_next / button.next_node_key / row.next_node_key)
  position_x   INT DEFAULT 0,
  position_y   INT DEFAULT 0,
  created_at   TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(flow_id, node_key)
);

CREATE TABLE IF NOT EXISTS flow_runs (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_id                 UUID NOT NULL REFERENCES flows(id) ON DELETE CASCADE,
  tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  contact_id              UUID REFERENCES clients(id) ON DELETE SET NULL,
  conversation_id         UUID REFERENCES whatsapp_conversations(id) ON DELETE SET NULL,
  status                  TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'handed_off', 'timed_out', 'failed')),
  current_node_key        TEXT,
  last_prompt_message_id  UUID REFERENCES whatsapp_messages(id) ON DELETE SET NULL,
  vars                    JSONB DEFAULT '{}'::JSONB,
  reprompt_count          INT DEFAULT 0,
  started_at              TIMESTAMPTZ DEFAULT NOW(),
  last_advanced_at        TIMESTAMPTZ DEFAULT NOW(),
  ended_at                TIMESTAMPTZ,
  end_reason              TEXT
);
-- Único guardarraíl de concurrencia: una run activa por contacto (sin locks, el motor atrapa el 23505 de este índice).
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_run_per_contact ON flow_runs(tenant_id, contact_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_flow_runs_active_advanced ON flow_runs(last_advanced_at) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_flow_runs_flow_started ON flow_runs(flow_id, started_at DESC);

CREATE TABLE IF NOT EXISTS flow_run_events (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_run_id  UUID NOT NULL REFERENCES flow_runs(id) ON DELETE CASCADE,
  event_type   TEXT NOT NULL CHECK (event_type IN ('started', 'node_entered', 'message_sent', 'reply_received', 'fallback_fired', 'handoff', 'timeout', 'error', 'completed')),
  node_key     TEXT,
  payload      JSONB DEFAULT '{}'::JSONB, -- nunca el texto crudo del usuario, solo text_length (mismo criterio de privacidad que wacrm)
  created_at   TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_flow_run_events_run_type ON flow_run_events(flow_run_id, event_type);
CREATE INDEX IF NOT EXISTS idx_flow_run_events_run_created ON flow_run_events(flow_run_id, created_at DESC);

-- Función atómica de contador (mismo patrón que automations 007 / broadcasts 005).
CREATE OR REPLACE FUNCTION increment_flow_execution_count(p_flow_id UUID)
RETURNS VOID AS $$
  UPDATE flows SET execution_count = execution_count + 1, last_executed_at = NOW() WHERE id = p_flow_id
$$ LANGUAGE SQL SECURITY DEFINER;

REVOKE ALL ON FUNCTION increment_flow_execution_count(UUID) FROM PUBLIC;

-- =====================================================
-- RLS
-- =====================================================
ALTER TABLE flows            ENABLE ROW LEVEL SECURITY;
ALTER TABLE flow_nodes       ENABLE ROW LEVEL SECURITY;
ALTER TABLE flow_runs        ENABLE ROW LEVEL SECURITY;
ALTER TABLE flow_run_events  ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "flows_select" ON flows;
DROP POLICY IF EXISTS "flows_select" ON flows;
CREATE POLICY "flows_select" ON flows FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "flows_write" ON flows;
DROP POLICY IF EXISTS "flows_write" ON flows;
CREATE POLICY "flows_write" ON flows FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

DROP POLICY IF EXISTS "flow_nodes_select" ON flow_nodes;
DROP POLICY IF EXISTS "flow_nodes_select" ON flow_nodes;
CREATE POLICY "flow_nodes_select" ON flow_nodes FOR SELECT
  USING (EXISTS (SELECT 1 FROM flows f WHERE f.id = flow_id AND f.tenant_id = current_tenant_id()));

DROP POLICY IF EXISTS "flow_nodes_write" ON flow_nodes;
DROP POLICY IF EXISTS "flow_nodes_write" ON flow_nodes;
CREATE POLICY "flow_nodes_write" ON flow_nodes FOR ALL
  USING (
    EXISTS (SELECT 1 FROM flows f WHERE f.id = flow_id AND f.tenant_id = current_tenant_id())
    AND current_user_role() IN ('admin', 'user', 'agent')
  );

-- flow_runs / flow_run_events: solo lectura para el cliente, escritura vía SUPABASE_ADMIN (motor + cron).
DROP POLICY IF EXISTS "flow_runs_select" ON flow_runs;
DROP POLICY IF EXISTS "flow_runs_select" ON flow_runs;
CREATE POLICY "flow_runs_select" ON flow_runs FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "flow_run_events_select" ON flow_run_events;
DROP POLICY IF EXISTS "flow_run_events_select" ON flow_run_events;
CREATE POLICY "flow_run_events_select" ON flow_run_events FOR SELECT
  USING (EXISTS (SELECT 1 FROM flow_runs r WHERE r.id = flow_run_id AND r.tenant_id = current_tenant_id()));

-- ===== 20260705000016_crm_ai_knowledge.sql =====
-- =====================================================
-- CRM — Base de conocimiento IA (RAG) + API pública (api_keys)
-- Puerto de wacrm 029_ai_reply.sql / 030_ai_knowledge.sql / 026_api_keys.sql
-- =====================================================

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS ai_knowledge_documents (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  content     TEXT NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_knowledge_chunks (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id   UUID NOT NULL REFERENCES ai_knowledge_documents(id) ON DELETE CASCADE,
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  chunk_index   INT NOT NULL,
  content       TEXT NOT NULL,
  fts           tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED,
  embedding     vector(1536)
);
CREATE INDEX IF NOT EXISTS idx_ai_chunks_fts ON ai_knowledge_chunks USING GIN(fts);
CREATE INDEX IF NOT EXISTS idx_ai_chunks_embedding ON ai_knowledge_chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS idx_ai_chunks_tenant ON ai_knowledge_chunks(tenant_id);

CREATE OR REPLACE FUNCTION match_ai_knowledge_fts(p_tenant_id UUID, p_query TEXT, p_match_count INT)
RETURNS TABLE(id UUID, content TEXT) AS $$
  SELECT id, content FROM ai_knowledge_chunks
  WHERE tenant_id = p_tenant_id AND fts @@ plainto_tsquery('simple', p_query)
  ORDER BY ts_rank(fts, plainto_tsquery('simple', p_query)) DESC
  LIMIT p_match_count
$$ LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION match_ai_knowledge_semantic(p_tenant_id UUID, p_query_embedding TEXT, p_match_count INT)
RETURNS TABLE(id UUID, content TEXT) AS $$
  SELECT id, content FROM ai_knowledge_chunks
  WHERE tenant_id = p_tenant_id AND embedding IS NOT NULL
  ORDER BY embedding <=> p_query_embedding::vector(1536)
  LIMIT p_match_count
$$ LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION match_ai_knowledge_fts(UUID, TEXT, INT) FROM PUBLIC;
REVOKE ALL ON FUNCTION match_ai_knowledge_semantic(UUID, TEXT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION match_ai_knowledge_fts(UUID, TEXT, INT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION match_ai_knowledge_semantic(UUID, TEXT, INT) TO authenticated, service_role;

-- =====================================================
-- Control del auto-reply (límite por conversación + sticky handoff)
-- =====================================================
ALTER TABLE whatsapp_conversations ADD COLUMN IF NOT EXISTS ai_autoreply_disabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE whatsapp_conversations ADD COLUMN IF NOT EXISTS ai_reply_count INT NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION claim_ai_reply_slot(p_conversation_id UUID, p_max_replies INT)
RETURNS BOOLEAN AS $$
  UPDATE whatsapp_conversations SET ai_reply_count = ai_reply_count + 1
  WHERE id = p_conversation_id AND ai_reply_count < p_max_replies
  RETURNING true
$$ LANGUAGE SQL SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION claim_ai_reply_slot(UUID, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION claim_ai_reply_slot(UUID, INT) TO service_role;

-- =====================================================
-- API pública — api_keys
-- =====================================================
CREATE TABLE IF NOT EXISTS api_keys (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  key_prefix     TEXT NOT NULL,
  key_hash       TEXT NOT NULL UNIQUE,
  scopes         TEXT[] NOT NULL DEFAULT '{}',
  last_used_at   TIMESTAMPTZ,
  expires_at     TIMESTAMPTZ,
  revoked_at     TIMESTAMPTZ,
  created_at     TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_api_keys_tenant ON api_keys(tenant_id);

-- =====================================================
-- RLS
-- =====================================================
ALTER TABLE ai_knowledge_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_knowledge_chunks    ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_keys               ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_knowledge_documents_select" ON ai_knowledge_documents;
DROP POLICY IF EXISTS "ai_knowledge_documents_select" ON ai_knowledge_documents;
CREATE POLICY "ai_knowledge_documents_select" ON ai_knowledge_documents FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "ai_knowledge_documents_write" ON ai_knowledge_documents;
DROP POLICY IF EXISTS "ai_knowledge_documents_write" ON ai_knowledge_documents;
CREATE POLICY "ai_knowledge_documents_write" ON ai_knowledge_documents FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

DROP POLICY IF EXISTS "ai_knowledge_chunks_select" ON ai_knowledge_chunks;
DROP POLICY IF EXISTS "ai_knowledge_chunks_select" ON ai_knowledge_chunks;
CREATE POLICY "ai_knowledge_chunks_select" ON ai_knowledge_chunks FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "api_keys_select" ON api_keys;
DROP POLICY IF EXISTS "api_keys_select" ON api_keys;
CREATE POLICY "api_keys_select" ON api_keys FOR SELECT
  USING (tenant_id = current_tenant_id() AND current_user_role() = 'admin');

DROP POLICY IF EXISTS "api_keys_write" ON api_keys;
DROP POLICY IF EXISTS "api_keys_write" ON api_keys;
CREATE POLICY "api_keys_write" ON api_keys FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() = 'admin');

-- ===== 20260706000017_whatsapp_ai_flag.sql =====
-- Identifica en whatsapp_messages qué mensajes salientes fueron generados por el agente IA
-- (vs. escritos manualmente por un humano desde el inbox), para poder mostrar un distintivo en el chat.
ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS is_ai BOOLEAN NOT NULL DEFAULT false;

-- ===== 20260706000018_ai_agent_settings.sql =====
-- Configuración del agente IA de WhatsApp: qué contexto puede usar y prompt adicional del usuario.
-- Vive en `tenants` porque es una única instancia (un tenant por VPS), no requiere tabla propia.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS ai_agent_custom_prompt TEXT;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS ai_agent_use_name BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS ai_agent_use_billing_status BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS ai_agent_use_knowledge_base BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS ai_agent_max_replies INT NOT NULL DEFAULT 50;

-- ===== 20260706000019_agent_objective.sql =====
-- Objetivo y datos de onboarding del agente IA de WhatsApp, para el wizard de instalación
-- por negocio (SaaS single-tenant). Vive en `tenants` siguiendo el patrón de la migración 018.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS ai_agent_objective TEXT NOT NULL DEFAULT 'qualify'
  CHECK (ai_agent_objective IN ('sell','book','qualify','follow_up'));
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS ai_agent_business_type TEXT;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS ai_agent_setup_completed BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS ai_agent_capture_fields JSONB NOT NULL DEFAULT '["name","email","subject"]';

-- ===== 20260706000020_appointments.sql =====
-- Fase B: reserva de citas por el agente IA conectando Google Calendar (OAuth por negocio).
-- Tokens de Google del negocio (una instancia = un negocio = una cuenta conectada).
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS google_calendar_refresh_token TEXT;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS google_calendar_email TEXT;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS google_calendar_id TEXT DEFAULT 'primary';
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS agent_availability JSONB
  DEFAULT '{"timezone":"Europe/Madrid","slot_minutes":30,"hours":{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"]}}';

CREATE TABLE IF NOT EXISTS appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  client_id UUID REFERENCES clients(id) ON DELETE SET NULL,
  conversation_id UUID REFERENCES whatsapp_conversations(id) ON DELETE SET NULL,
  google_event_id TEXT,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at   TIMESTAMPTZ NOT NULL,
  title TEXT,
  status TEXT NOT NULL DEFAULT 'pending_confirmation'
    CHECK (status IN ('pending_confirmation','confirmed','cancelled','rescheduled','completed','no_show')),
  reminder_sent_at TIMESTAMPTZ,
  created_by TEXT NOT NULL DEFAULT 'agent',
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_appointments_reminder ON appointments(starts_at) WHERE status='confirmed' AND reminder_sent_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_appointments_tenant ON appointments(tenant_id, starts_at);

ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "appointments_select" ON appointments;
DROP POLICY IF EXISTS "appointments_select" ON appointments;
CREATE POLICY "appointments_select" ON appointments FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "appointments_write" ON appointments;
DROP POLICY IF EXISTS "appointments_write" ON appointments;
CREATE POLICY "appointments_write" ON appointments FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

-- ===== 20260706000021_agent_followups.sql =====
-- Fase C: seguimiento automático de leads fríos con plantillas de WhatsApp.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS agent_followup_enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS agent_followup_steps JSONB
  DEFAULT '[{"delay_hours":24,"template_name":"recordatorio_suave"},{"delay_hours":72,"template_name":"reactivacion"}]';

CREATE TABLE IF NOT EXISTS agent_followup_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  client_id UUID REFERENCES clients(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES whatsapp_conversations(id) ON DELETE CASCADE,
  step_index INT NOT NULL,
  template_name TEXT NOT NULL,
  run_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','running','sent','cancelled','failed')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_followup_run_at ON agent_followup_tasks(run_at) WHERE status='pending';
CREATE INDEX IF NOT EXISTS idx_followup_client ON agent_followup_tasks(client_id) WHERE status='pending';

ALTER TABLE agent_followup_tasks ENABLE ROW LEVEL SECURITY;
-- Solo lectura para el cliente (la escritura la hace SUPABASE_ADMIN, igual que automation_pending_executions).
DROP POLICY IF EXISTS "agent_followup_tasks_select" ON agent_followup_tasks;
DROP POLICY IF EXISTS "agent_followup_tasks_select" ON agent_followup_tasks;
CREATE POLICY "agent_followup_tasks_select" ON agent_followup_tasks FOR SELECT
  USING (tenant_id = current_tenant_id());

-- ===== 20260709000022_agent_objectives_multi.sql =====
-- El agente puede tener varios objetivos a la vez (calificar + seguimiento + reservar, etc.).
-- Se sustituye el objetivo único por una lista; se backfillea desde el valor previo.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS ai_agent_objectives JSONB NOT NULL DEFAULT '["qualify"]';
UPDATE tenants
  SET ai_agent_objectives = jsonb_build_array(COALESCE(ai_agent_objective, 'qualify'))
  WHERE ai_agent_objectives = '["qualify"]'::jsonb AND ai_agent_objective IS DISTINCT FROM 'qualify';

-- ===== 20261027000023_client_from_systeme.sql =====
-- Marca manual en la ficha del cliente para indicar que proviene de Systeme.io
-- (lo marca el usuario a mano; distinto del campo `source` que setea la integración automática).
ALTER TABLE clients ADD COLUMN IF NOT EXISTS from_systeme BOOLEAN NOT NULL DEFAULT false;

-- ===== 20261125000024_drop_pipelines_broadcasts_flows.sql =====
-- 024 — Elimina Pipelines, Broadcasts y Flows (retirados del producto el 25-nov-2026).
-- IRREVERSIBLE: borra las tablas y sus datos. El código ya no las usa.

DROP TABLE IF EXISTS flow_run_events CASCADE;
DROP TABLE IF EXISTS flow_runs CASCADE;
DROP TABLE IF EXISTS flow_nodes CASCADE;
DROP TABLE IF EXISTS flows CASCADE;
DROP FUNCTION IF EXISTS increment_flow_execution_count(UUID);

DROP TABLE IF EXISTS broadcast_recipients CASCADE;
DROP TABLE IF EXISTS broadcasts CASCADE;
DROP FUNCTION IF EXISTS broadcast_recipient_aggregate_trigger() CASCADE;
DROP FUNCTION IF EXISTS recompute_broadcast_counts(UUID);
DROP FUNCTION IF EXISTS _bcast_cols_for_status(TEXT);
DROP FUNCTION IF EXISTS _bcast_bump(UUID, TEXT, INT);

DROP TABLE IF EXISTS crm_deals CASCADE;
DROP TABLE IF EXISTS crm_pipeline_stages CASCADE;
DROP TABLE IF EXISTS crm_pipelines CASCADE;

-- ===== 20261125000025_drop_automations.sql =====
-- 025 — Elimina Automatizaciones (retiradas del producto el 25-nov-2026).
-- IRREVERSIBLE: borra las tablas y sus datos. El código ya no las usa.
DROP TABLE IF EXISTS automation_pending_executions CASCADE;
DROP TABLE IF EXISTS automation_logs CASCADE;
DROP TABLE IF EXISTS automation_steps CASCADE;
DROP TABLE IF EXISTS automations CASCADE;
DROP FUNCTION IF EXISTS increment_automation_execution_count(UUID);

-- ===== 20261125000026_project_dates.sql =====
-- 026 — Fecha de inicio y de fin en los proyectos.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS start_date DATE;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS end_date   DATE;

-- ===== 20261125000027_tasks.sql =====
-- 027 — Tareas sueltas (las que no salen de un informe de reunión).
CREATE TABLE IF NOT EXISTS tasks (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  notes       TEXT,
  due_date    DATE,
  due_time    TEXT,
  client_id   UUID REFERENCES clients(id) ON DELETE SET NULL,
  project_id  UUID REFERENCES projects(id) ON DELETE SET NULL,
  done_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tasks_tenant_open ON tasks(tenant_id, done_at, due_date);

ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tasks_select" ON tasks;
DROP POLICY IF EXISTS "tasks_select" ON tasks;
CREATE POLICY "tasks_select" ON tasks FOR SELECT
  USING (tenant_id = current_tenant_id());
DROP POLICY IF EXISTS "tasks_write" ON tasks;
DROP POLICY IF EXISTS "tasks_write" ON tasks;
CREATE POLICY "tasks_write" ON tasks FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

-- ===== 20261126000028_conversation_contact_data.sql =====
-- 028 — Datos que el contacto va dando por WhatsApp, antes de convertirlo en cliente.
ALTER TABLE whatsapp_conversations ADD COLUMN IF NOT EXISTS contact_data JSONB NOT NULL DEFAULT '{}'::jsonb;

-- ===== 20261127000029_appointment_meta.sql =====
-- 029 — Datos de la videollamada (enlace de Meet, email del cliente, recordatorios enviados).
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS meta JSONB NOT NULL DEFAULT '{}'::jsonb;

-- ===== 20261127000030_project_kind_training.sql =====
-- 030 — Dos tipos de proyecto: para un cliente, o formación propia (con costes, precio por asistente y contexto para el agente).
ALTER TABLE projects ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'client';
ALTER TABLE projects ADD COLUMN IF NOT EXISTS training JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE projects ALTER COLUMN client_id DROP NOT NULL;

-- ===== 20261129000031_client_emails.sql =====
-- 031 — Correos de los clientes: lo que llega (y lo que se les envía) al buzón del negocio se guarda en su ficha.
CREATE TABLE IF NOT EXISTS client_emails (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  client_id       UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  message_id      TEXT NOT NULL,                -- identificador del correo (Message-ID); evita duplicados
  direction       TEXT NOT NULL DEFAULT 'in',   -- in = lo escribe el cliente · out = se le envía a él
  from_addr       TEXT,
  to_addr         TEXT,
  subject         TEXT,
  snippet         TEXT,
  body            TEXT,
  attachments     JSONB NOT NULL DEFAULT '[]'::jsonb,   -- [{name, size}] (solo nombres, no el fichero)
  sent_at         TIMESTAMPTZ NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, client_id, message_id)
);
CREATE INDEX IF NOT EXISTS idx_client_emails_client ON client_emails(client_id, sent_at DESC);

ALTER TABLE client_emails ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "client_emails_select" ON client_emails;
DROP POLICY IF EXISTS "client_emails_select" ON client_emails;
CREATE POLICY "client_emails_select" ON client_emails FOR SELECT
  USING (tenant_id = current_tenant_id());
DROP POLICY IF EXISTS "client_emails_write" ON client_emails;
DROP POLICY IF EXISTS "client_emails_write" ON client_emails;
CREATE POLICY "client_emails_write" ON client_emails FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

-- ===== 20261130000000_tenant_business.sql =====
-- Perfil del negocio: quién firma, cuándo se da videollamada, embudos… (antes escrito en el código).
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS business JSONB NOT NULL DEFAULT '{}'::jsonb;

-- ===== 20261201000032_campaigns.sql =====
-- Campañas de WhatsApp con secuencia de pasos (texto, audio, vídeo, imagen o plantilla). Portado desde WAYP.
CREATE TABLE IF NOT EXISTS wa_campaigns (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','paused')),
  hook_key      TEXT NOT NULL UNIQUE,
  entry         JSONB NOT NULL DEFAULT '{}'::jsonb,   -- { direct: bool, link_slug: text }
  steps         JSONB NOT NULL DEFAULT '[]'::jsonb,
  tags          JSONB NOT NULL DEFAULT '{}'::jsonb,   -- etiquetas de Systeme.io: { enter, reply, button, done }
  stop_on_reply BOOLEAN NOT NULL DEFAULT false,
  agent_replies BOOLEAN NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS wa_campaign_contacts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  campaign_id     UUID NOT NULL REFERENCES wa_campaigns(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES whatsapp_conversations(id) ON DELETE SET NULL,
  phone           TEXT NOT NULL,
  name            TEXT,
  email           TEXT,
  source          TEXT NOT NULL DEFAULT 'webhook',
  fields          JSONB NOT NULL DEFAULT '{}'::jsonb,  -- todos los campos que llegaron de Systeme.io
  replied_at      TIMESTAMPTZ,
  clicked_at      TIMESTAMPTZ,
  step            INT  NOT NULL DEFAULT 0,
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','waiting','done','stopped','failed')),
  next_at         TIMESTAMPTZ,
  tries           INT  NOT NULL DEFAULT 0,
  last_error      TEXT,
  log             JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, phone)
);
CREATE INDEX IF NOT EXISTS wa_campaign_contacts_due ON wa_campaign_contacts (status, next_at);
CREATE INDEX IF NOT EXISTS wa_campaign_contacts_conv ON wa_campaign_contacts (conversation_id);
ALTER TABLE wa_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE wa_campaign_contacts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS wa_campaigns_tenant ON wa_campaigns;
DROP POLICY IF EXISTS wa_campaigns_tenant ON wa_campaigns;
CREATE POLICY wa_campaigns_tenant ON wa_campaigns USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
DROP POLICY IF EXISTS wa_campaign_contacts_tenant ON wa_campaign_contacts;
DROP POLICY IF EXISTS wa_campaign_contacts_tenant ON wa_campaign_contacts;
CREATE POLICY wa_campaign_contacts_tenant ON wa_campaign_contacts USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());

-- ===== 20261201000033_tickets.sql =====
-- Tickets de soporte del cliente (se abren desde su portal o desde la ficha del cliente).
CREATE TABLE IF NOT EXISTS tickets (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  client_id   UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  project_id  UUID REFERENCES projects(id) ON DELETE SET NULL,
  number      BIGINT GENERATED ALWAYS AS IDENTITY,
  subject     TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','answered','closed')),
  messages    JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS tickets_tenant_status ON tickets (tenant_id, status);
CREATE INDEX IF NOT EXISTS tickets_client ON tickets (client_id);
ALTER TABLE tickets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tickets_tenant ON tickets;
DROP POLICY IF EXISTS tickets_tenant ON tickets;
CREATE POLICY tickets_tenant ON tickets USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());

-- ===== 20261204000035_campaign_results.sql =====
-- 035_campaign_results.sql — resultados de cada campaña: objetivo, conversión, coste y recomendaciones.
-- Se puede ejecutar más de una vez. Sin esta migración el servidor sigue funcionando: las campañas se
-- listan como antes y los resultados salen vacíos.

-- Campaña: qué se considera conversión, con qué precio se estima el coste y hasta cuánto se puede gastar.
ALTER TABLE wa_campaigns ADD COLUMN IF NOT EXISTS goal             JSONB NOT NULL DEFAULT '{"type":"purchase","label":"Compra","value":null}'::jsonb; -- { type: purchase|booking|reply|manual, label, value }
ALTER TABLE wa_campaigns ADD COLUMN IF NOT EXISTS currency         TEXT  NOT NULL DEFAULT 'EUR';   -- moneda de los ingresos y del precio estimado
ALTER TABLE wa_campaigns ADD COLUMN IF NOT EXISTS cost_per_message NUMERIC(10,4);                  -- precio estimado de cada plantilla enviada fuera de las 24 h
ALTER TABLE wa_campaigns ADD COLUMN IF NOT EXISTS budget_limit     NUMERIC(12,2);                  -- tope de gasto; al alcanzarlo la campaña se pausa sola
ALTER TABLE wa_campaigns ADD COLUMN IF NOT EXISTS paused_reason    TEXT;                           -- por qué se pausó sola (tope de gasto)
ALTER TABLE wa_campaigns ADD COLUMN IF NOT EXISTS analysis         JSONB;                          -- último análisis con recomendaciones
ALTER TABLE wa_campaigns ADD COLUMN IF NOT EXISTS analysis_at      TIMESTAMPTZ;

-- Persona de la campaña: si ha cumplido el objetivo y lo que ha costado escribirle.
ALTER TABLE wa_campaign_contacts ADD COLUMN IF NOT EXISTS converted_at      TIMESTAMPTZ;
ALTER TABLE wa_campaign_contacts ADD COLUMN IF NOT EXISTS conversion_value  NUMERIC(12,2);
ALTER TABLE wa_campaign_contacts ADD COLUMN IF NOT EXISTS conversion_source TEXT;                   -- systeme | agenda | reply | manual
ALTER TABLE wa_campaign_contacts ADD COLUMN IF NOT EXISTS paid_messages     INT NOT NULL DEFAULT 0; -- plantillas enviadas fuera de la ventana de 24 h
ALTER TABLE wa_campaign_contacts ADD COLUMN IF NOT EXISTS cost              NUMERIC(12,4) NOT NULL DEFAULT 0; -- último coste calculado (real + estimado)
ALTER TABLE wa_campaign_contacts ADD COLUMN IF NOT EXISTS cost_estimated    BOOLEAN NOT NULL DEFAULT false;   -- true = algún mensaje sin coste real confirmado por YCloud
ALTER TABLE wa_campaign_contacts ADD COLUMN IF NOT EXISTS charges           JSONB NOT NULL DEFAULT '[]'::jsonb; -- [{ id (mensaje de YCloud), step, at, real, cur, type, cat, failed }]

CREATE INDEX IF NOT EXISTS wa_campaign_contacts_converted ON wa_campaign_contacts (campaign_id) WHERE converted_at IS NOT NULL;

-- PostgREST guarda en caché las columnas: se le avisa para que vea las nuevas sin reiniciar.
NOTIFY pgrst, 'reload schema';

-- ===== 20261205000036_verifactu.sql =====
-- 036_verifactu.sql — Veri*factu: datos fiscales, emisión de facturas y registros de facturación encadenados.
-- Se puede ejecutar más de una vez. Mientras «tenants.verifactu.enabled» no sea true, el programa
-- factura como siempre: nada de lo que hay aquí cambia su comportamiento.

-- ── Emisor y cliente ─────────────────────────────────────────
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS country   VARCHAR(2) NOT NULL DEFAULT 'ES';
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS verifactu JSONB NOT NULL DEFAULT '{}'::jsonb;  -- { enabled, env: test|prod, … }
-- Identificación de quien no tiene NIF español: 02 NIF-IVA, 03 pasaporte, 04 documento del país,
-- 05 certificado de residencia, 06 otro, 07 no censado. Vacío = NIF español.
ALTER TABLE clients ADD COLUMN IF NOT EXISTS id_type VARCHAR(2);

-- ── Factura ──────────────────────────────────────────────────
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS issued_at            TIMESTAMPTZ;  -- emisión: desde aquí no se toca
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS operation_date       DATE;         -- fecha de la operación, si no es la de emisión
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS invoice_kind         VARCHAR(2);   -- F1 completa, F2 simplificada, R1–R5 rectificativa
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS rectification_type   VARCHAR(1);   -- S sustitución, I por diferencias
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS rectification_reason TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS zero_tax_reason      VARCHAR(2);   -- por qué las líneas sin IVA no lo llevan: E1–E6, N1, N2, S2
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS tax_breakdown        JSONB;        -- [{ rate, base, amount, reason }]
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS issue_snapshot       JSONB;        -- datos fiscales de emisor y cliente tal como eran al emitir
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS number_reserved_at   TIMESTAMPTZ;  -- número definitivo ya asignado a un borrador que se está emitiendo
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS annulled_at          TIMESTAMPTZ;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS issued_pdf_path      TEXT;         -- el PDF de la factura tal como se emitió

-- Las rectificativas pasan a numerarse con su propia secuencia (antes se contaban las existentes).
-- Se arranca cada secuencia en el número más alto que ya haya.
-- («credit_note» no cabía en la columna: se amplía.)
ALTER TABLE invoice_sequences ALTER COLUMN type TYPE VARCHAR(20);
ALTER TABLE invoice_sequences DROP CONSTRAINT IF EXISTS invoice_sequences_type_check;
ALTER TABLE invoice_sequences ADD CONSTRAINT invoice_sequences_type_check CHECK (type IN ('invoice', 'quote', 'credit_note'));
INSERT INTO invoice_sequences (tenant_id, type, year, last_number)
SELECT r.tenant_id, 'credit_note', (substring(r.invoice_number from '-(\d{4})-\d+$'))::smallint, max((substring(r.invoice_number from '-(\d+)$'))::int)
  FROM invoices r JOIN invoices o ON o.id = r.converted_from_id AND o.type = 'invoice'
 WHERE r.type = 'invoice' AND r.invoice_number ~ '-\d{4}-\d+$'
 GROUP BY 1, 3
ON CONFLICT (tenant_id, type, year) DO UPDATE SET last_number = GREATEST(invoice_sequences.last_number, EXCLUDED.last_number);

-- Una factura emitida no se borra ni se le cambia el contenido: solo su estado de cobro y sus enlaces.
CREATE OR REPLACE FUNCTION invoices_issued_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.issued_at IS NOT NULL OR OLD.number_reserved_at IS NOT NULL THEN
      RAISE EXCEPTION 'Una factura emitida no se puede borrar: se rectifica o se anula.' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  -- Una subsanación (registro nuevo que corrige uno rechazado) puede actualizar los datos fiscales
  -- congelados; solo la hace verifactu_append, que lo marca en la transacción.
  IF OLD.issued_at IS NOT NULL AND current_setting('verifactu.subsanacion', true) = '1' THEN
    IF NEW.issued_at IS DISTINCT FROM OLD.issued_at OR NEW.invoice_number IS DISTINCT FROM OLD.invoice_number
       OR NEW.total IS DISTINCT FROM OLD.total OR NEW.tax_amount IS DISTINCT FROM OLD.tax_amount OR NEW.items IS DISTINCT FROM OLD.items THEN
      RAISE EXCEPTION 'Una subsanación no cambia el número, la fecha ni los importes de la factura.' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.issued_at IS NOT NULL AND (
       NEW.issued_at       IS DISTINCT FROM OLD.issued_at
    OR NEW.invoice_number  IS DISTINCT FROM OLD.invoice_number
    OR NEW.tenant_id       IS DISTINCT FROM OLD.tenant_id
    OR NEW.client_id       IS DISTINCT FROM OLD.client_id
    OR NEW.type            IS DISTINCT FROM OLD.type
    OR NEW.items           IS DISTINCT FROM OLD.items
    OR NEW.subtotal        IS DISTINCT FROM OLD.subtotal
    OR NEW.tax_rate        IS DISTINCT FROM OLD.tax_rate
    OR NEW.tax_amount      IS DISTINCT FROM OLD.tax_amount
    OR NEW.discount_amount IS DISTINCT FROM OLD.discount_amount
    OR NEW.total           IS DISTINCT FROM OLD.total
    OR NEW.currency        IS DISTINCT FROM OLD.currency
    OR NEW.operation_date  IS DISTINCT FROM OLD.operation_date
    OR NEW.invoice_kind    IS DISTINCT FROM OLD.invoice_kind
    OR NEW.rectification_type   IS DISTINCT FROM OLD.rectification_type
    OR NEW.rectification_reason IS DISTINCT FROM OLD.rectification_reason
    OR NEW.zero_tax_reason IS DISTINCT FROM OLD.zero_tax_reason
    OR NEW.tax_breakdown   IS DISTINCT FROM OLD.tax_breakdown
    OR NEW.issue_snapshot  IS DISTINCT FROM OLD.issue_snapshot
    OR NEW.converted_from_id IS DISTINCT FROM OLD.converted_from_id
    OR NEW.status = 'draft'
  ) THEN
    RAISE EXCEPTION 'Una factura emitida no se puede modificar: se rectifica o se anula.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS invoices_issued_guard ON invoices;
DROP TRIGGER IF EXISTS invoices_issued_guard ON invoices;
CREATE TRIGGER invoices_issued_guard BEFORE UPDATE OR DELETE ON invoices FOR EACH ROW EXECUTE FUNCTION invoices_issued_guard();

-- ── Registros de facturación ─────────────────────────────────
-- Uno de alta por factura emitida y uno de anulación por factura anulada, encadenados por su huella.
CREATE TABLE IF NOT EXISTS verifactu_records (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  seq            BIGINT NOT NULL,                      -- posición en la cadena de esta instalación
  kind           VARCHAR(10) NOT NULL CHECK (kind IN ('alta', 'anulacion')),
  invoice_id     UUID NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
  emitter_nif    VARCHAR(20) NOT NULL,
  invoice_number VARCHAR(60) NOT NULL,
  invoice_date   VARCHAR(10) NOT NULL,                 -- DD-MM-AAAA, tal como va en el registro
  invoice_kind   VARCHAR(2),
  tax_total      VARCHAR(20),
  total          VARCHAR(20),
  prev_huella    VARCHAR(64),
  huella         VARCHAR(64) NOT NULL,
  generated_at   VARCHAR(25) NOT NULL,                 -- FechaHoraHusoGenRegistro
  payload        JSONB NOT NULL,                       -- todo lo necesario para montar el XML del registro
  env            VARCHAR(4) NOT NULL DEFAULT 'test',
  -- Envío a la Agencia Tributaria (lo único que cambia después de crear el registro)
  status         VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'accepted_with_errors', 'rejected')),
  superseded     BOOLEAN NOT NULL DEFAULT FALSE,       -- un registro posterior lo ha subsanado
  tries          INT NOT NULL DEFAULT 0,
  next_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at        TIMESTAMPTZ,
  last_error     TEXT,
  aeat_csv       TEXT,
  aeat_response  JSONB,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, seq),
  UNIQUE (tenant_id, huella)
);
CREATE INDEX IF NOT EXISTS verifactu_records_invoice ON verifactu_records (invoice_id);
CREATE INDEX IF NOT EXISTS verifactu_records_queue   ON verifactu_records (tenant_id, seq) WHERE status = 'pending';

-- Cabeza de la cadena de cada instalación.
CREATE TABLE IF NOT EXISTS verifactu_chain (
  tenant_id   UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE RESTRICT,
  last_seq    BIGINT NOT NULL DEFAULT 0,
  last_huella VARCHAR(64),
  -- Control de flujo: la Agencia Tributaria indica cuánto esperar entre envíos.
  wait_seconds INT NOT NULL DEFAULT 60,
  last_send_at TIMESTAMPTZ
);

-- Un registro no se borra ni se le cambia el contenido; solo avanza el estado de su envío.
CREATE OR REPLACE FUNCTION verifactu_records_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Los registros de facturación no se pueden borrar.' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.seq IS DISTINCT FROM OLD.seq OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.invoice_id IS DISTINCT FROM OLD.invoice_id OR NEW.emitter_nif IS DISTINCT FROM OLD.emitter_nif
     OR NEW.invoice_number IS DISTINCT FROM OLD.invoice_number OR NEW.invoice_date IS DISTINCT FROM OLD.invoice_date
     OR NEW.invoice_kind IS DISTINCT FROM OLD.invoice_kind OR NEW.tax_total IS DISTINCT FROM OLD.tax_total
     OR NEW.total IS DISTINCT FROM OLD.total OR NEW.prev_huella IS DISTINCT FROM OLD.prev_huella
     OR NEW.huella IS DISTINCT FROM OLD.huella OR NEW.generated_at IS DISTINCT FROM OLD.generated_at
     OR NEW.payload IS DISTINCT FROM OLD.payload OR NEW.env IS DISTINCT FROM OLD.env OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Los registros de facturación no se pueden modificar.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS verifactu_records_guard ON verifactu_records;
DROP TRIGGER IF EXISTS verifactu_records_guard ON verifactu_records;
CREATE TRIGGER verifactu_records_guard BEFORE UPDATE OR DELETE ON verifactu_records FOR EACH ROW EXECUTE FUNCTION verifactu_records_guard();

-- Añade un registro al final de la cadena y, en la misma operación, deja la factura emitida o anulada.
-- Con p_record.subsanacion = true es un registro que corrige a otro de la misma factura que la
-- Agencia Tributaria rechazó o aceptó con errores: no emite de nuevo, solo actualiza los datos
-- fiscales congelados de la factura y marca el anterior como subsanado.
-- El programa calcula la huella a partir de la del último registro que ha leído (p_expected_seq): si
-- entretanto la cadena ha avanzado, se rechaza (CHAIN_MOVED) y el programa lo reintenta.
CREATE OR REPLACE FUNCTION verifactu_append(p_tenant UUID, p_expected_seq BIGINT, p_record JSONB, p_invoice JSONB)
RETURNS verifactu_records AS $$
DECLARE
  v_seq BIGINT;
  v_rec verifactu_records;
  v_inv UUID := (p_record->>'invoice_id')::uuid;
  v_fix BOOLEAN := COALESCE((p_record->>'subsanacion')::boolean, FALSE);
BEGIN
  INSERT INTO verifactu_chain (tenant_id) VALUES (p_tenant) ON CONFLICT (tenant_id) DO NOTHING;
  SELECT last_seq INTO v_seq FROM verifactu_chain WHERE tenant_id = p_tenant FOR UPDATE;
  IF v_seq <> p_expected_seq THEN
    RAISE EXCEPTION 'CHAIN_MOVED' USING ERRCODE = '40001';
  END IF;
  PERFORM 1 FROM invoices WHERE id = v_inv AND tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La factura no existe.' USING ERRCODE = 'P0002'; END IF;
  IF v_fix THEN
    IF NOT EXISTS (SELECT 1 FROM verifactu_records WHERE invoice_id = v_inv AND kind = p_record->>'kind' AND NOT superseded AND status IN ('rejected', 'accepted_with_errors')) THEN
      RAISE EXCEPTION 'NOTHING_TO_FIX' USING ERRCODE = 'P0001';
    END IF;
    UPDATE verifactu_records SET superseded = TRUE WHERE invoice_id = v_inv AND kind = p_record->>'kind' AND NOT superseded;
  ELSIF EXISTS (SELECT 1 FROM verifactu_records WHERE invoice_id = v_inv AND kind = p_record->>'kind') THEN
    RAISE EXCEPTION 'ALREADY_REGISTERED' USING ERRCODE = '23505';
  END IF;

  INSERT INTO verifactu_records (tenant_id, seq, kind, invoice_id, emitter_nif, invoice_number, invoice_date, invoice_kind,
                                 tax_total, total, prev_huella, huella, generated_at, payload, env)
  VALUES (p_tenant, v_seq + 1, p_record->>'kind', v_inv, p_record->>'emitter_nif', p_record->>'invoice_number', p_record->>'invoice_date',
          p_record->>'invoice_kind', p_record->>'tax_total', p_record->>'total', NULLIF(p_record->>'prev_huella', ''), p_record->>'huella',
          p_record->>'generated_at', p_record->'payload', COALESCE(p_record->>'env', 'test'))
  RETURNING * INTO v_rec;
  UPDATE verifactu_chain SET last_seq = v_seq + 1, last_huella = v_rec.huella WHERE tenant_id = p_tenant;

  IF v_fix THEN
    IF p_record->>'kind' = 'alta' THEN
      PERFORM set_config('verifactu.subsanacion', '1', true);
      UPDATE invoices SET issue_snapshot = p_invoice->'issue_snapshot', issued_pdf_path = NULL, updated_at = NOW() WHERE id = v_inv AND tenant_id = p_tenant;
      PERFORM set_config('verifactu.subsanacion', '0', true);
    END IF;
  ELSIF p_record->>'kind' = 'alta' THEN
    UPDATE invoices SET
      status = COALESCE(p_invoice->>'status', status), issued_at = (p_invoice->>'issued_at')::timestamptz,
      sent_at = COALESCE(sent_at, (p_invoice->>'issued_at')::timestamptz),
      operation_date = (p_invoice->>'operation_date')::date, invoice_kind = p_invoice->>'invoice_kind',
      tax_breakdown = p_invoice->'tax_breakdown', issue_snapshot = p_invoice->'issue_snapshot', updated_at = NOW()
    WHERE id = v_inv AND tenant_id = p_tenant AND issued_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'La factura ya estaba emitida.' USING ERRCODE = '23505'; END IF;
  ELSE
    UPDATE invoices SET status = 'cancelled', annulled_at = NOW(), updated_at = NOW() WHERE id = v_inv AND tenant_id = p_tenant AND issued_at IS NOT NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Solo se anula una factura emitida.' USING ERRCODE = 'P0001'; END IF;
  END IF;
  RETURN v_rec;
END;
$$ LANGUAGE plpgsql;

ALTER TABLE verifactu_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE verifactu_chain   ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON verifactu_records, verifactu_chain FROM anon, authenticated;
REVOKE ALL ON FUNCTION verifactu_append(UUID, BIGINT, JSONB, JSONB) FROM PUBLIC, anon, authenticated;
GRANT ALL ON verifactu_records, verifactu_chain TO service_role;
GRANT EXECUTE ON FUNCTION verifactu_append(UUID, BIGINT, JSONB, JSONB) TO service_role;

NOTIFY pgrst, 'reload schema';

-- ===== 20261208000038_seguridad_acceso_directo.sql =====
-- Seguridad (auditoría 8-dic-2026). Se puede pasar más de una vez.
--
-- El programa lee y escribe con la clave de servicio; el navegador solo usa Supabase para iniciar sesión.
-- Aun así, cualquier usuario con sesión podía hablar directamente con la base de datos (con la clave pública
-- y su sesión) y las reglas antiguas le dejaban, por ejemplo, cambiarse a administrador o leer la llave de
-- Google Calendar guardada en «tenants». Aquí se cierra esa puerta entera: nadie que no sea el servidor
-- puede leer ni escribir tablas.

-- 1. Ni «anon» (sin sesión) ni «authenticated» (con sesión) tienen permisos sobre tablas y contadores.
REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
-- …ni los tendrán las tablas que se creen a partir de ahora.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES    FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated, PUBLIC;

-- 2. Las funciones propias solo las ejecuta el servidor. De paso se fija dónde buscan las tablas
--    (search_path), para que nadie pueda colarles una tabla con el mismo nombre en otro esquema.
DO $$
DECLARE f RECORD;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('current_tenant_id', 'current_user_role', 'auth_tenant_id', 'next_invoice_number',
                        'match_ai_knowledge_fts', 'match_ai_knowledge_semantic', 'claim_ai_reply_slot')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    EXECUTE format('ALTER FUNCTION %s SET search_path = public, extensions', f.sig);
  END LOOP;
END $$;

-- 3. Reglas antiguas (primer esquema) que ya no deben existir: dejaban escribir a cualquier usuario del
--    negocio, sin mirar su rol. Las reglas actuales (002 y siguientes) no se tocan.
DROP POLICY IF EXISTS users_modify   ON users;
DROP POLICY IF EXISTS tenants_select ON tenants;
DROP POLICY IF EXISTS tenants_update ON tenants;
DO $$
DECLARE t TEXT; a TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['templates', 'stripe_events', 'webhook_log', 'audit_log'] LOOP
    FOREACH a IN ARRAY ARRAY['insert', 'update', 'delete'] LOOP
      IF to_regclass('public.' || t) IS NOT NULL THEN
        EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_' || a, t);
      END IF;
    END LOOP;
  END LOOP;
END $$;

-- 4. Tabla de contadores del primer esquema: sin reglas, así que se cierra del todo.
ALTER TABLE IF EXISTS invoice_counters ENABLE ROW LEVEL SECURITY;

-- 5. Comprobación: esta consulta tiene que salir VACÍA (ningún permiso de tabla para anon/authenticated).
SELECT grantee, table_name, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated')
ORDER BY table_name, grantee;

-- ===== 20261209000039_usage_costs.sql =====
-- 039 · Control de costes: lo que cuesta cada consulta a la IA y cada plantilla de WhatsApp.
-- Se puede ejecutar más de una vez.
CREATE TABLE IF NOT EXISTS usage_costs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  source          TEXT NOT NULL CHECK (source IN ('ai', 'whatsapp')),
  kind            TEXT NOT NULL,
  model           TEXT,
  conversation_id UUID REFERENCES whatsapp_conversations(id) ON DELETE SET NULL,
  client_id       UUID REFERENCES clients(id) ON DELETE SET NULL,
  tokens_in       INTEGER NOT NULL DEFAULT 0,
  tokens_cached   INTEGER NOT NULL DEFAULT 0,
  tokens_out      INTEGER NOT NULL DEFAULT 0,
  amount          NUMERIC(14, 6) NOT NULL DEFAULT 0,
  currency        TEXT NOT NULL DEFAULT 'USD',
  estimated       BOOLEAN NOT NULL DEFAULT false,
  ref             TEXT UNIQUE
);
CREATE INDEX IF NOT EXISTS usage_costs_tenant_day ON usage_costs (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS usage_costs_conversation ON usage_costs (conversation_id);
CREATE INDEX IF NOT EXISTS usage_costs_client ON usage_costs (client_id);

-- Solo el programa (clave de servicio) lee y escribe: sin reglas y sin permisos para el navegador.
ALTER TABLE usage_costs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON usage_costs FROM anon, authenticated;

-- ===== 20261217000041_prospeccion.sql =====
-- 041 · Prospección: campañas de búsqueda de negocios, negocios encontrados y lista de «no molestar».
-- Se puede ejecutar más de una vez.
CREATE TABLE IF NOT EXISTS prospect_campaigns (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  name          TEXT NOT NULL,
  product       TEXT NOT NULL DEFAULT '',
  sectors       JSONB NOT NULL DEFAULT '[]',
  zone          TEXT NOT NULL DEFAULT '',
  max_leads     INTEGER NOT NULL DEFAULT 30,
  requirements  JSONB NOT NULL DEFAULT '{}',
  signals       TEXT NOT NULL DEFAULT '',
  exclusions    TEXT NOT NULL DEFAULT '',
  success_case  TEXT NOT NULL DEFAULT '',
  min_score     INTEGER NOT NULL DEFAULT 60,
  max_cost_usd  NUMERIC(8, 2) NOT NULL DEFAULT 3,
  cost_usd      NUMERIC(10, 4) NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'borrador' CHECK (status IN ('borrador', 'buscando', 'lista', 'error')),
  step          TEXT NOT NULL DEFAULT '',
  error         TEXT,
  stats         JSONB NOT NULL DEFAULT '{}',
  started_at    TIMESTAMPTZ,
  finished_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS prospect_campaigns_tenant ON prospect_campaigns (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS prospect_leads (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  campaign_id     UUID REFERENCES prospect_campaigns(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  place_id        TEXT NOT NULL,
  name            TEXT NOT NULL,
  category        TEXT NOT NULL DEFAULT '',
  address         TEXT NOT NULL DEFAULT '',
  city            TEXT NOT NULL DEFAULT '',
  postal_code     TEXT NOT NULL DEFAULT '',
  lat             DOUBLE PRECISION,
  lng             DOUBLE PRECISION,
  phone_e164      TEXT NOT NULL DEFAULT '',
  phone_kind      TEXT NOT NULL DEFAULT '',
  emails          JSONB NOT NULL DEFAULT '[]',
  website         TEXT NOT NULL DEFAULT '',
  domain          TEXT NOT NULL DEFAULT '',
  rating          NUMERIC(3, 1),
  reviews_count   INTEGER NOT NULL DEFAULT 0,
  opening_hours   JSONB NOT NULL DEFAULT '[]',
  maps_url        TEXT NOT NULL DEFAULT '',
  whatsapp_status TEXT NOT NULL DEFAULT 'no_detectado' CHECK (whatsapp_status IN ('confirmado', 'probable', 'no_detectado')),
  chain           BOOLEAN NOT NULL DEFAULT false,
  score           INTEGER NOT NULL DEFAULT 0,
  reasons         JSONB NOT NULL DEFAULT '[]',
  evidence        JSONB NOT NULL DEFAULT '[]',
  angle           TEXT NOT NULL DEFAULT '',
  script          TEXT NOT NULL DEFAULT '',
  stage           TEXT NOT NULL DEFAULT 'nuevo' CHECK (stage IN ('nuevo', 'volver', 'interesado', 'cita', 'no_interesado', 'descartado')),
  next_date       DATE,
  appointment     JSONB,
  systeme_contact_id BIGINT,
  history         JSONB NOT NULL DEFAULT '[]',
  UNIQUE (tenant_id, place_id)
);
CREATE INDEX IF NOT EXISTS prospect_leads_campaign ON prospect_leads (campaign_id);
CREATE INDEX IF NOT EXISTS prospect_leads_stage ON prospect_leads (tenant_id, stage);

CREATE TABLE IF NOT EXISTS prospect_suppression (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  place_id    TEXT,
  email       TEXT,
  domain      TEXT,
  phone       TEXT,
  name        TEXT NOT NULL DEFAULT '',
  reason      TEXT NOT NULL DEFAULT 'manual'
);
CREATE INDEX IF NOT EXISTS prospect_suppression_tenant ON prospect_suppression (tenant_id);

-- Solo el programa (clave de servicio) lee y escribe: sin reglas y sin permisos para el navegador.
ALTER TABLE prospect_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE prospect_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE prospect_suppression ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON prospect_campaigns, prospect_leads, prospect_suppression FROM anon, authenticated;

-- ===== 20261217000042_prospeccion_secuencias.sql =====
-- 042 · Prospección: secuencia de mensajes (correo con seguimiento y plantillas de WhatsApp).
-- Se puede ejecutar más de una vez.
ALTER TABLE prospect_campaigns ADD COLUMN IF NOT EXISTS sequence JSONB NOT NULL DEFAULT '{}';

ALTER TABLE prospect_leads ADD COLUMN IF NOT EXISTS seq_state        TEXT CHECK (seq_state IN ('activo', 'terminado', 'parado'));
ALTER TABLE prospect_leads ADD COLUMN IF NOT EXISTS seq_next_at      TIMESTAMPTZ;
ALTER TABLE prospect_leads ADD COLUMN IF NOT EXISTS seq_last_sent_at TIMESTAMPTZ;
ALTER TABLE prospect_leads ADD COLUMN IF NOT EXISTS seq_token        TEXT;
ALTER TABLE prospect_leads ADD COLUMN IF NOT EXISTS seq              JSONB;
ALTER TABLE prospect_leads ADD COLUMN IF NOT EXISTS wa_consent_at    TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS prospect_leads_seq_token ON prospect_leads (seq_token) WHERE seq_token IS NOT NULL;
CREATE INDEX IF NOT EXISTS prospect_leads_seq_due ON prospect_leads (seq_next_at) WHERE seq_state = 'activo';

-- ===== 20261217000043_prospeccion_campanas_correo.sql =====
-- 043 · Prospección: las campañas de correo dejan de ir unidas a una búsqueda.
-- Cada campaña (secuencia de mensajes) es una ficha propia, y en ella puede entrar un negocio de cualquier búsqueda.
-- Se puede ejecutar más de una vez.
CREATE TABLE IF NOT EXISTS prospect_sequences (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  name        TEXT NOT NULL,
  definition  JSONB NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS prospect_sequences_tenant ON prospect_sequences (tenant_id);

ALTER TABLE prospect_leads ADD COLUMN IF NOT EXISTS seq_id UUID REFERENCES prospect_sequences(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS prospect_leads_seq_id ON prospect_leads (seq_id) WHERE seq_id IS NOT NULL;

-- Solo el programa (clave de servicio) lee y escribe: sin reglas y sin permisos para el navegador.
ALTER TABLE prospect_sequences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON prospect_sequences FROM anon, authenticated;

-- ===== 20261220000044_costes_prospeccion.sql =====
-- 044 · Costes de Prospección: cada búsqueda de negocios (Apify) queda apuntada en la tabla de costes, y cada
-- gasto de Prospección dice a qué búsqueda pertenece. Así el coste no se pierde al repetir o borrar una búsqueda
-- y se puede calcular el coste por respuesta y por cliente de cada una.
-- Se puede ejecutar más de una vez.

-- 1) La tabla admite un tercer origen de gasto: las búsquedas de negocios.
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
           WHERE conrelid = 'usage_costs'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%source%'
  LOOP EXECUTE format('ALTER TABLE usage_costs DROP CONSTRAINT %I', c.conname); END LOOP;
END $$;
ALTER TABLE usage_costs ADD CONSTRAINT usage_costs_source_check CHECK (source IN ('ai', 'whatsapp', 'apify'));

-- 2) A qué búsqueda pertenece el gasto. Si la búsqueda se borra, el gasto se conserva.
ALTER TABLE usage_costs ADD COLUMN IF NOT EXISTS search_id UUID REFERENCES prospect_campaigns(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS usage_costs_search ON usage_costs (search_id);

-- 3) Lo ya gastado en las búsquedas hechas hasta hoy (una fila por búsqueda; no se duplica si se repite).
INSERT INTO usage_costs (tenant_id, created_at, source, kind, amount, currency, estimated, ref, search_id)
SELECT tenant_id, COALESCE(finished_at, created_at), 'apify', 'prospeccion_busqueda', cost_usd, 'USD', false, 'apify:busqueda:' || id, id
FROM prospect_campaigns c WHERE cost_usd > 0
  AND NOT EXISTS (SELECT 1 FROM usage_costs u WHERE u.search_id = c.id AND u.source = 'apify')
ON CONFLICT (ref) DO NOTHING;

-- 4) La IA ya apuntada: lo consultado mientras duraba una búsqueda es «puntuar negocios» de esa búsqueda…
UPDATE usage_costs u SET search_id = c.id
FROM prospect_campaigns c
WHERE u.source = 'ai' AND u.kind = 'prospeccion' AND u.search_id IS NULL AND u.tenant_id = c.tenant_id
  AND c.started_at IS NOT NULL AND u.created_at >= c.started_at
  AND u.created_at <= COALESCE(c.finished_at, c.started_at + interval '30 minutes') + interval '5 seconds';

-- …y lo consultado fuera de una búsqueda, hasta este cambio, era el asistente de campañas (se apuntaba con el
-- mismo nombre). La fecha fija evita tocar nada posterior si esto se ejecuta otra vez.
UPDATE usage_costs SET kind = 'prospeccion_correos'
WHERE source = 'ai' AND kind = 'prospeccion' AND search_id IS NULL AND created_at < '2026-12-20T17:30:00Z';

-- ===== db/install/90_despues.sql =====
-- ── Columnas que en la instalación original se añadieron a mano ──────────────
-- No estaban en ninguna migración (detectadas comparando una base nueva con la real).
ALTER TABLE clients ADD COLUMN IF NOT EXISTS billing_email VARCHAR(255);
ALTER TABLE clients ADD COLUMN IF NOT EXISTS billing_name TEXT;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS billing_phone VARCHAR(30);
ALTER TABLE clients ADD COLUMN IF NOT EXISTS contact_email VARCHAR(255);
ALTER TABLE clients ADD COLUMN IF NOT EXISTS contact_name TEXT;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS contact_phone VARCHAR(30);
ALTER TABLE clients ADD COLUMN IF NOT EXISTS website TEXT;
ALTER TABLE design_reports ADD COLUMN IF NOT EXISTS full_analysis JSONB;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS accepted_by VARCHAR(255);
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS accepted_ip VARCHAR(45);
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS payment_plan VARCHAR(20) DEFAULT 'full';
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS payment_plan_deposit_pi VARCHAR(255);

-- ── Estados de factura y presupuesto que usa el programa ────────────────────
-- «converted» (presupuesto pasado a factura) y «accepted» (presupuesto firmado) faltaban en la restricción.
ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_status_check;
ALTER TABLE invoices ADD CONSTRAINT invoices_status_check CHECK (status IN (
  'draft', 'sent', 'viewed', 'paid', 'partially_paid', 'refunded', 'overdue', 'cancelled', 'converted', 'accepted'
));

-- ── Almacenes de ficheros ───────────────────────────────────────────────────
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('invoices', 'invoices', FALSE, 10485760, ARRAY['application/pdf', 'image/png', 'image/jpeg', 'image/webp'])
ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('logos', 'logos', TRUE, 2097152, ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'])
ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('wa-media', 'wa-media', TRUE, 16777216)
ON CONFLICT (id) DO NOTHING;

-- ── Permisos ────────────────────────────────────────────────────────────────
-- Solo el servidor del programa (service_role) toca las tablas. El navegador únicamente inicia
-- sesión; no lee ni escribe tablas directamente, así que ni «anon» ni «authenticated» tienen acceso.
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL ON ALL TABLES    IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES    TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO service_role;

REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated, PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES    FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated, PUBLIC;

-- Esta regla dejaba a un usuario cambiarse a sí mismo de negocio y de rol.
DROP POLICY IF EXISTS users_update_self ON users;

-- ── Registro de migraciones aplicadas (lo usa el actualizador) ──────────────
CREATE TABLE IF NOT EXISTS schema_migrations (
  name       TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY;

-- Migraciones ya incluidas en esta instalación
INSERT INTO schema_migrations (name) VALUES
  ('20260620000001_initial_schema'),
  ('20260620000002_rls_policies'),
  ('20260621000004_control_plane'),
  ('20260623000005_pdf_template'),
  ('20260623000006_payment_link'),
  ('20260623000007_design_reports'),
  ('20260623000008_security_hardening'),
  ('20260625000009_credit_note'),
  ('20260704000010_whatsapp_inbox'),
  ('20260704000011_crm_contacts'),
  ('20260704000012_crm_pipelines'),
  ('20260704000013_crm_automations'),
  ('20260705000014_crm_broadcasts'),
  ('20260705000015_crm_flows'),
  ('20260705000016_crm_ai_knowledge'),
  ('20260706000017_whatsapp_ai_flag'),
  ('20260706000018_ai_agent_settings'),
  ('20260706000019_agent_objective'),
  ('20260706000020_appointments'),
  ('20260706000021_agent_followups'),
  ('20260709000022_agent_objectives_multi'),
  ('20261027000023_client_from_systeme'),
  ('20261125000024_drop_pipelines_broadcasts_flows'),
  ('20261125000025_drop_automations'),
  ('20261125000026_project_dates'),
  ('20261125000027_tasks'),
  ('20261126000028_conversation_contact_data'),
  ('20261127000029_appointment_meta'),
  ('20261127000030_project_kind_training'),
  ('20261129000031_client_emails'),
  ('20261130000000_tenant_business'),
  ('20261201000032_campaigns'),
  ('20261201000033_tickets'),
  ('20261204000035_campaign_results'),
  ('20261205000036_verifactu'),
  ('20261208000038_seguridad_acceso_directo'),
  ('20261209000039_usage_costs'),
  ('20261217000041_prospeccion'),
  ('20261217000042_prospeccion_secuencias'),
  ('20261217000043_prospeccion_campanas_correo'),
  ('20261220000044_costes_prospeccion')
ON CONFLICT (name) DO NOTHING;

COMMIT;

NOTIFY pgrst, 'reload schema';

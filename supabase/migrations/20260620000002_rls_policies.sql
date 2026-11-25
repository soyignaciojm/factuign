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
CREATE POLICY "tenant_select" ON tenants FOR SELECT
  USING (id = current_tenant_id());

DROP POLICY IF EXISTS "tenant_update" ON tenants;
CREATE POLICY "tenant_update" ON tenants FOR UPDATE
  USING (id = current_tenant_id() AND current_user_role() = 'admin');

-- =====================================================
-- USERS
-- =====================================================
DROP POLICY IF EXISTS "users_select" ON users;
CREATE POLICY "users_select" ON users FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "users_update_self" ON users;
CREATE POLICY "users_update_self" ON users FOR UPDATE
  USING (id = auth.uid());

DROP POLICY IF EXISTS "users_admin_all" ON users;
CREATE POLICY "users_admin_all" ON users FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() = 'admin');

-- =====================================================
-- CLIENTS
-- =====================================================
DROP POLICY IF EXISTS "clients_select" ON clients;
CREATE POLICY "clients_select" ON clients FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "clients_insert" ON clients;
CREATE POLICY "clients_insert" ON clients FOR INSERT
  WITH CHECK (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user'));

DROP POLICY IF EXISTS "clients_update" ON clients;
CREATE POLICY "clients_update" ON clients FOR UPDATE
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user'));

DROP POLICY IF EXISTS "clients_delete" ON clients;
CREATE POLICY "clients_delete" ON clients FOR DELETE
  USING (tenant_id = current_tenant_id() AND current_user_role() = 'admin');

-- =====================================================
-- PROJECTS
-- =====================================================
DROP POLICY IF EXISTS "projects_select" ON projects;
CREATE POLICY "projects_select" ON projects FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "projects_insert" ON projects;
CREATE POLICY "projects_insert" ON projects FOR INSERT
  WITH CHECK (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user'));

DROP POLICY IF EXISTS "projects_update" ON projects;
CREATE POLICY "projects_update" ON projects FOR UPDATE
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user'));

DROP POLICY IF EXISTS "projects_delete" ON projects;
CREATE POLICY "projects_delete" ON projects FOR DELETE
  USING (tenant_id = current_tenant_id() AND current_user_role() = 'admin');

-- =====================================================
-- INVOICES
-- =====================================================
DROP POLICY IF EXISTS "invoices_select" ON invoices;
CREATE POLICY "invoices_select" ON invoices FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "invoices_insert" ON invoices;
CREATE POLICY "invoices_insert" ON invoices FOR INSERT
  WITH CHECK (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user'));

DROP POLICY IF EXISTS "invoices_update" ON invoices;
CREATE POLICY "invoices_update" ON invoices FOR UPDATE
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user'));

DROP POLICY IF EXISTS "invoices_delete" ON invoices;
CREATE POLICY "invoices_delete" ON invoices FOR DELETE
  USING (tenant_id = current_tenant_id() AND current_user_role() = 'admin');

-- =====================================================
-- TEMPLATES
-- =====================================================
DROP POLICY IF EXISTS "templates_all" ON templates;
CREATE POLICY "templates_all" ON templates FOR ALL
  USING (tenant_id = current_tenant_id());

-- =====================================================
-- STRIPE EVENTS, WEBHOOK LOG, AUDIT LOG — read only for users
-- =====================================================
DROP POLICY IF EXISTS "stripe_events_select" ON stripe_events;
CREATE POLICY "stripe_events_select" ON stripe_events FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "webhook_log_select" ON webhook_log;
CREATE POLICY "webhook_log_select" ON webhook_log FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "audit_log_select" ON audit_log;
CREATE POLICY "audit_log_select" ON audit_log FOR SELECT
  USING (tenant_id = current_tenant_id() AND current_user_role() = 'admin');

-- =====================================================
-- INVOICE SEQUENCES — backend only (service_role bypasses RLS)
-- =====================================================
DROP POLICY IF EXISTS "invoice_sequences_all" ON invoice_sequences;
CREATE POLICY "invoice_sequences_all" ON invoice_sequences FOR ALL
  USING (tenant_id = current_tenant_id());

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
CREATE POLICY "crm_tags_select" ON crm_tags FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "crm_tags_write" ON crm_tags;
CREATE POLICY "crm_tags_write" ON crm_tags FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

DROP POLICY IF EXISTS "crm_client_tags_select" ON crm_client_tags;
CREATE POLICY "crm_client_tags_select" ON crm_client_tags FOR SELECT
  USING (EXISTS (SELECT 1 FROM clients c WHERE c.id = client_id AND c.tenant_id = current_tenant_id()));

DROP POLICY IF EXISTS "crm_client_tags_write" ON crm_client_tags;
CREATE POLICY "crm_client_tags_write" ON crm_client_tags FOR ALL
  USING (
    EXISTS (SELECT 1 FROM clients c WHERE c.id = client_id AND c.tenant_id = current_tenant_id())
    AND current_user_role() IN ('admin', 'user', 'agent')
  );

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
CREATE POLICY "crm_pipelines_select" ON crm_pipelines FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "crm_pipelines_write" ON crm_pipelines;
CREATE POLICY "crm_pipelines_write" ON crm_pipelines FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user'));

DROP POLICY IF EXISTS "crm_pipeline_stages_select" ON crm_pipeline_stages;
CREATE POLICY "crm_pipeline_stages_select" ON crm_pipeline_stages FOR SELECT
  USING (EXISTS (SELECT 1 FROM crm_pipelines p WHERE p.id = pipeline_id AND p.tenant_id = current_tenant_id()));

DROP POLICY IF EXISTS "crm_pipeline_stages_write" ON crm_pipeline_stages;
CREATE POLICY "crm_pipeline_stages_write" ON crm_pipeline_stages FOR ALL
  USING (
    EXISTS (SELECT 1 FROM crm_pipelines p WHERE p.id = pipeline_id AND p.tenant_id = current_tenant_id())
    AND current_user_role() IN ('admin', 'user')
  );

DROP POLICY IF EXISTS "crm_deals_select" ON crm_deals;
CREATE POLICY "crm_deals_select" ON crm_deals FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "crm_deals_write" ON crm_deals;
CREATE POLICY "crm_deals_write" ON crm_deals FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

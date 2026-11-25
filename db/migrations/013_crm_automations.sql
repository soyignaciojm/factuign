-- =====================================================
-- CRM — Motor de automatizaciones (puerto de wacrm 006/007,
-- adaptado a single-tenant: tenant_id en vez de account_id)
-- =====================================================

-- Columnas que el motor necesita sobre whatsapp_conversations
-- (steps assign_conversation / close_conversation, paridad con wacrm.conversations).
ALTER TABLE whatsapp_conversations ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'open';
ALTER TABLE whatsapp_conversations ADD COLUMN IF NOT EXISTS assigned_agent_id UUID REFERENCES users(id) ON DELETE SET NULL;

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
CREATE POLICY "automations_select" ON automations FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "automations_write" ON automations;
CREATE POLICY "automations_write" ON automations FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

DROP POLICY IF EXISTS "automation_steps_select" ON automation_steps;
CREATE POLICY "automation_steps_select" ON automation_steps FOR SELECT
  USING (EXISTS (SELECT 1 FROM automations a WHERE a.id = automation_id AND a.tenant_id = current_tenant_id()));

DROP POLICY IF EXISTS "automation_steps_write" ON automation_steps;
CREATE POLICY "automation_steps_write" ON automation_steps FOR ALL
  USING (
    EXISTS (SELECT 1 FROM automations a WHERE a.id = automation_id AND a.tenant_id = current_tenant_id())
    AND current_user_role() IN ('admin', 'user', 'agent')
  );

-- automation_logs: solo lectura para el cliente; el motor escribe con SUPABASE_ADMIN (bypass RLS).
DROP POLICY IF EXISTS "automation_logs_select" ON automation_logs;
CREATE POLICY "automation_logs_select" ON automation_logs FOR SELECT
  USING (tenant_id = current_tenant_id());

-- automation_pending_executions: sin políticas de cliente, solo SUPABASE_ADMIN (igual que wacrm).

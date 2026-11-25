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
CREATE POLICY "flows_select" ON flows FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "flows_write" ON flows;
CREATE POLICY "flows_write" ON flows FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

DROP POLICY IF EXISTS "flow_nodes_select" ON flow_nodes;
CREATE POLICY "flow_nodes_select" ON flow_nodes FOR SELECT
  USING (EXISTS (SELECT 1 FROM flows f WHERE f.id = flow_id AND f.tenant_id = current_tenant_id()));

DROP POLICY IF EXISTS "flow_nodes_write" ON flow_nodes;
CREATE POLICY "flow_nodes_write" ON flow_nodes FOR ALL
  USING (
    EXISTS (SELECT 1 FROM flows f WHERE f.id = flow_id AND f.tenant_id = current_tenant_id())
    AND current_user_role() IN ('admin', 'user', 'agent')
  );

-- flow_runs / flow_run_events: solo lectura para el cliente, escritura vía SUPABASE_ADMIN (motor + cron).
DROP POLICY IF EXISTS "flow_runs_select" ON flow_runs;
CREATE POLICY "flow_runs_select" ON flow_runs FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "flow_run_events_select" ON flow_run_events;
CREATE POLICY "flow_run_events_select" ON flow_run_events FOR SELECT
  USING (EXISTS (SELECT 1 FROM flow_runs r WHERE r.id = flow_run_id AND r.tenant_id = current_tenant_id()));

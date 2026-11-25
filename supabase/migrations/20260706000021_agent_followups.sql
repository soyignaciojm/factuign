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
CREATE POLICY "agent_followup_tasks_select" ON agent_followup_tasks FOR SELECT
  USING (tenant_id = current_tenant_id());

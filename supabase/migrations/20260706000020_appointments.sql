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
CREATE POLICY "appointments_select" ON appointments FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "appointments_write" ON appointments;
CREATE POLICY "appointments_write" ON appointments FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

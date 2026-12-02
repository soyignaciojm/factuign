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
CREATE POLICY tickets_tenant ON tickets USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());

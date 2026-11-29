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
CREATE POLICY "client_emails_select" ON client_emails FOR SELECT
  USING (tenant_id = current_tenant_id());
DROP POLICY IF EXISTS "client_emails_write" ON client_emails;
CREATE POLICY "client_emails_write" ON client_emails FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

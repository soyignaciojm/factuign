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

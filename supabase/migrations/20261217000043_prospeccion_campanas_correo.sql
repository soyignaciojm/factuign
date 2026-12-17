-- 043 · Prospección: las campañas de correo dejan de ir unidas a una búsqueda.
-- Cada campaña (secuencia de mensajes) es una ficha propia, y en ella puede entrar un negocio de cualquier búsqueda.
-- Se puede ejecutar más de una vez.
CREATE TABLE IF NOT EXISTS prospect_sequences (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  name        TEXT NOT NULL,
  definition  JSONB NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS prospect_sequences_tenant ON prospect_sequences (tenant_id);

ALTER TABLE prospect_leads ADD COLUMN IF NOT EXISTS seq_id UUID REFERENCES prospect_sequences(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS prospect_leads_seq_id ON prospect_leads (seq_id) WHERE seq_id IS NOT NULL;

-- Solo el programa (clave de servicio) lee y escribe: sin reglas y sin permisos para el navegador.
ALTER TABLE prospect_sequences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON prospect_sequences FROM anon, authenticated;

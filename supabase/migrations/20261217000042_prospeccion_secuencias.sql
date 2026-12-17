-- 042 · Prospección: secuencia de mensajes (correo con seguimiento y plantillas de WhatsApp).
-- Se puede ejecutar más de una vez.
ALTER TABLE prospect_campaigns ADD COLUMN IF NOT EXISTS sequence JSONB NOT NULL DEFAULT '{}';

ALTER TABLE prospect_leads ADD COLUMN IF NOT EXISTS seq_state        TEXT CHECK (seq_state IN ('activo', 'terminado', 'parado'));
ALTER TABLE prospect_leads ADD COLUMN IF NOT EXISTS seq_next_at      TIMESTAMPTZ;
ALTER TABLE prospect_leads ADD COLUMN IF NOT EXISTS seq_last_sent_at TIMESTAMPTZ;
ALTER TABLE prospect_leads ADD COLUMN IF NOT EXISTS seq_token        TEXT;
ALTER TABLE prospect_leads ADD COLUMN IF NOT EXISTS seq              JSONB;
ALTER TABLE prospect_leads ADD COLUMN IF NOT EXISTS wa_consent_at    TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS prospect_leads_seq_token ON prospect_leads (seq_token) WHERE seq_token IS NOT NULL;
CREATE INDEX IF NOT EXISTS prospect_leads_seq_due ON prospect_leads (seq_next_at) WHERE seq_state = 'activo';

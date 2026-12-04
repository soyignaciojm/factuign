-- 035_campaign_results.sql — resultados de cada campaña: objetivo, conversión, coste y recomendaciones.
-- Se puede ejecutar más de una vez. Sin esta migración el servidor sigue funcionando: las campañas se
-- listan como antes y los resultados salen vacíos.
BEGIN;

-- Campaña: qué se considera conversión, con qué precio se estima el coste y hasta cuánto se puede gastar.
ALTER TABLE wa_campaigns ADD COLUMN IF NOT EXISTS goal             JSONB NOT NULL DEFAULT '{"type":"purchase","label":"Compra","value":null}'::jsonb; -- { type: purchase|booking|reply|manual, label, value }
ALTER TABLE wa_campaigns ADD COLUMN IF NOT EXISTS currency         TEXT  NOT NULL DEFAULT 'EUR';   -- moneda de los ingresos y del precio estimado
ALTER TABLE wa_campaigns ADD COLUMN IF NOT EXISTS cost_per_message NUMERIC(10,4);                  -- precio estimado de cada plantilla enviada fuera de las 24 h
ALTER TABLE wa_campaigns ADD COLUMN IF NOT EXISTS budget_limit     NUMERIC(12,2);                  -- tope de gasto; al alcanzarlo la campaña se pausa sola
ALTER TABLE wa_campaigns ADD COLUMN IF NOT EXISTS paused_reason    TEXT;                           -- por qué se pausó sola (tope de gasto)
ALTER TABLE wa_campaigns ADD COLUMN IF NOT EXISTS analysis         JSONB;                          -- último análisis con recomendaciones
ALTER TABLE wa_campaigns ADD COLUMN IF NOT EXISTS analysis_at      TIMESTAMPTZ;

-- Persona de la campaña: si ha cumplido el objetivo y lo que ha costado escribirle.
ALTER TABLE wa_campaign_contacts ADD COLUMN IF NOT EXISTS converted_at      TIMESTAMPTZ;
ALTER TABLE wa_campaign_contacts ADD COLUMN IF NOT EXISTS conversion_value  NUMERIC(12,2);
ALTER TABLE wa_campaign_contacts ADD COLUMN IF NOT EXISTS conversion_source TEXT;                   -- systeme | agenda | reply | manual
ALTER TABLE wa_campaign_contacts ADD COLUMN IF NOT EXISTS paid_messages     INT NOT NULL DEFAULT 0; -- plantillas enviadas fuera de la ventana de 24 h
ALTER TABLE wa_campaign_contacts ADD COLUMN IF NOT EXISTS cost              NUMERIC(12,4) NOT NULL DEFAULT 0; -- último coste calculado (real + estimado)
ALTER TABLE wa_campaign_contacts ADD COLUMN IF NOT EXISTS cost_estimated    BOOLEAN NOT NULL DEFAULT false;   -- true = algún mensaje sin coste real confirmado por YCloud
ALTER TABLE wa_campaign_contacts ADD COLUMN IF NOT EXISTS charges           JSONB NOT NULL DEFAULT '[]'::jsonb; -- [{ id (mensaje de YCloud), step, at, real, cur, type, cat, failed }]

CREATE INDEX IF NOT EXISTS wa_campaign_contacts_converted ON wa_campaign_contacts (campaign_id) WHERE converted_at IS NOT NULL;

COMMIT;

-- PostgREST guarda en caché las columnas: se le avisa para que vea las nuevas sin reiniciar.
NOTIFY pgrst, 'reload schema';

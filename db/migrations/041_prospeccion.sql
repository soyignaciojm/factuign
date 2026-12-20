-- 041 · Prospección: campañas de búsqueda de negocios, negocios encontrados y lista de «no molestar».
-- Se puede ejecutar más de una vez.
CREATE TABLE IF NOT EXISTS prospect_campaigns (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  name          TEXT NOT NULL,
  product       TEXT NOT NULL DEFAULT '',
  sectors       JSONB NOT NULL DEFAULT '[]',
  zone          TEXT NOT NULL DEFAULT '',
  max_leads     INTEGER NOT NULL DEFAULT 30,
  requirements  JSONB NOT NULL DEFAULT '{}',
  signals       TEXT NOT NULL DEFAULT '',
  exclusions    TEXT NOT NULL DEFAULT '',
  success_case  TEXT NOT NULL DEFAULT '',
  min_score     INTEGER NOT NULL DEFAULT 60,
  max_cost_usd  NUMERIC(8, 2) NOT NULL DEFAULT 3,
  cost_usd      NUMERIC(10, 4) NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'borrador' CHECK (status IN ('borrador', 'buscando', 'lista', 'error')),
  step          TEXT NOT NULL DEFAULT '',
  error         TEXT,
  stats         JSONB NOT NULL DEFAULT '{}',
  started_at    TIMESTAMPTZ,
  finished_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS prospect_campaigns_tenant ON prospect_campaigns (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS prospect_leads (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  campaign_id     UUID REFERENCES prospect_campaigns(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  place_id        TEXT NOT NULL,
  name            TEXT NOT NULL,
  category        TEXT NOT NULL DEFAULT '',
  address         TEXT NOT NULL DEFAULT '',
  city            TEXT NOT NULL DEFAULT '',
  postal_code     TEXT NOT NULL DEFAULT '',
  lat             DOUBLE PRECISION,
  lng             DOUBLE PRECISION,
  phone_e164      TEXT NOT NULL DEFAULT '',
  phone_kind      TEXT NOT NULL DEFAULT '',
  emails          JSONB NOT NULL DEFAULT '[]',
  website         TEXT NOT NULL DEFAULT '',
  domain          TEXT NOT NULL DEFAULT '',
  rating          NUMERIC(3, 1),
  reviews_count   INTEGER NOT NULL DEFAULT 0,
  opening_hours   JSONB NOT NULL DEFAULT '[]',
  maps_url        TEXT NOT NULL DEFAULT '',
  whatsapp_status TEXT NOT NULL DEFAULT 'no_detectado' CHECK (whatsapp_status IN ('confirmado', 'probable', 'no_detectado')),
  chain           BOOLEAN NOT NULL DEFAULT false,
  score           INTEGER NOT NULL DEFAULT 0,
  reasons         JSONB NOT NULL DEFAULT '[]',
  evidence        JSONB NOT NULL DEFAULT '[]',
  angle           TEXT NOT NULL DEFAULT '',
  script          TEXT NOT NULL DEFAULT '',
  stage           TEXT NOT NULL DEFAULT 'nuevo' CHECK (stage IN ('nuevo', 'volver', 'interesado', 'cita', 'no_interesado', 'descartado')),
  next_date       DATE,
  appointment     JSONB,
  systeme_contact_id BIGINT,
  history         JSONB NOT NULL DEFAULT '[]',
  UNIQUE (tenant_id, place_id)
);
CREATE INDEX IF NOT EXISTS prospect_leads_campaign ON prospect_leads (campaign_id);
CREATE INDEX IF NOT EXISTS prospect_leads_stage ON prospect_leads (tenant_id, stage);

CREATE TABLE IF NOT EXISTS prospect_suppression (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  place_id    TEXT,
  email       TEXT,
  domain      TEXT,
  phone       TEXT,
  name        TEXT NOT NULL DEFAULT '',
  reason      TEXT NOT NULL DEFAULT 'manual'
);
CREATE INDEX IF NOT EXISTS prospect_suppression_tenant ON prospect_suppression (tenant_id);

-- Solo el programa (clave de servicio) lee y escribe: sin reglas y sin permisos para el navegador.
ALTER TABLE prospect_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE prospect_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE prospect_suppression ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON prospect_campaigns, prospect_leads, prospect_suppression FROM anon, authenticated;

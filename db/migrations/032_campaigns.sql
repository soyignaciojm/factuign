-- Campañas de WhatsApp con secuencia de pasos (texto, audio, vídeo, imagen o plantilla). Portado desde WAYP.
CREATE TABLE IF NOT EXISTS wa_campaigns (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','paused')),
  hook_key      TEXT NOT NULL UNIQUE,
  entry         JSONB NOT NULL DEFAULT '{}'::jsonb,   -- { direct: bool, link_slug: text }
  steps         JSONB NOT NULL DEFAULT '[]'::jsonb,
  tags          JSONB NOT NULL DEFAULT '{}'::jsonb,   -- etiquetas de Systeme.io: { enter, reply, button, done }
  stop_on_reply BOOLEAN NOT NULL DEFAULT false,
  agent_replies BOOLEAN NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS wa_campaign_contacts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  campaign_id     UUID NOT NULL REFERENCES wa_campaigns(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES whatsapp_conversations(id) ON DELETE SET NULL,
  phone           TEXT NOT NULL,
  name            TEXT,
  email           TEXT,
  source          TEXT NOT NULL DEFAULT 'webhook',
  fields          JSONB NOT NULL DEFAULT '{}'::jsonb,  -- todos los campos que llegaron de Systeme.io
  replied_at      TIMESTAMPTZ,
  clicked_at      TIMESTAMPTZ,
  step            INT  NOT NULL DEFAULT 0,
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','waiting','done','stopped','failed')),
  next_at         TIMESTAMPTZ,
  tries           INT  NOT NULL DEFAULT 0,
  last_error      TEXT,
  log             JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, phone)
);
CREATE INDEX IF NOT EXISTS wa_campaign_contacts_due ON wa_campaign_contacts (status, next_at);
CREATE INDEX IF NOT EXISTS wa_campaign_contacts_conv ON wa_campaign_contacts (conversation_id);
ALTER TABLE wa_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE wa_campaign_contacts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS wa_campaigns_tenant ON wa_campaigns;
CREATE POLICY wa_campaigns_tenant ON wa_campaigns USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
DROP POLICY IF EXISTS wa_campaign_contacts_tenant ON wa_campaign_contacts;
CREATE POLICY wa_campaign_contacts_tenant ON wa_campaign_contacts USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());

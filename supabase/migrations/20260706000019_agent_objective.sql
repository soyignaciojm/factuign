-- Objetivo y datos de onboarding del agente IA de WhatsApp, para el wizard de instalación
-- por negocio (SaaS single-tenant). Vive en `tenants` siguiendo el patrón de la migración 018.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS ai_agent_objective TEXT NOT NULL DEFAULT 'qualify'
  CHECK (ai_agent_objective IN ('sell','book','qualify','follow_up'));
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS ai_agent_business_type TEXT;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS ai_agent_setup_completed BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS ai_agent_capture_fields JSONB NOT NULL DEFAULT '["name","email","subject"]';

-- Configuración del agente IA de WhatsApp: qué contexto puede usar y prompt adicional del usuario.
-- Vive en `tenants` porque es una única instancia (un tenant por VPS), no requiere tabla propia.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS ai_agent_custom_prompt TEXT;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS ai_agent_use_name BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS ai_agent_use_billing_status BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS ai_agent_use_knowledge_base BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS ai_agent_max_replies INT NOT NULL DEFAULT 50;

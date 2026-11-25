-- Identifica en whatsapp_messages qué mensajes salientes fueron generados por el agente IA
-- (vs. escritos manualmente por un humano desde el inbox), para poder mostrar un distintivo en el chat.
ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS is_ai BOOLEAN NOT NULL DEFAULT false;

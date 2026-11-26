-- 028 — Datos que el contacto va dando por WhatsApp, antes de convertirlo en cliente.
ALTER TABLE whatsapp_conversations ADD COLUMN IF NOT EXISTS contact_data JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 029 — Datos de la videollamada (enlace de Meet, email del cliente, recordatorios enviados).
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS meta JSONB NOT NULL DEFAULT '{}'::jsonb;

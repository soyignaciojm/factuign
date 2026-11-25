-- Ampliar tipo en invoice_sequences para soportar facturas rectificativas
ALTER TABLE invoice_sequences DROP CONSTRAINT IF EXISTS invoice_sequences_type_check;
ALTER TABLE invoice_sequences ADD CONSTRAINT invoice_sequences_type_check
  CHECK (type IN ('invoice', 'quote', 'credit_note'));

-- Añadir prefijo de rectificativas al perfil del tenant (por defecto 'R')
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS credit_note_prefix VARCHAR(10) DEFAULT 'R';

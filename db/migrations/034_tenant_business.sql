-- Perfil del negocio: quién firma, cuándo se da videollamada, embudos… (antes escrito en el código).
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS business JSONB NOT NULL DEFAULT '{}'::jsonb;

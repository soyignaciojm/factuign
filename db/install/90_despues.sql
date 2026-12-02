-- ── Columnas que en la instalación original se añadieron a mano ──────────────
-- No estaban en ninguna migración (detectadas comparando una base nueva con la real).
ALTER TABLE clients ADD COLUMN IF NOT EXISTS billing_email VARCHAR(255);
ALTER TABLE clients ADD COLUMN IF NOT EXISTS billing_name TEXT;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS billing_phone VARCHAR(30);
ALTER TABLE clients ADD COLUMN IF NOT EXISTS contact_email VARCHAR(255);
ALTER TABLE clients ADD COLUMN IF NOT EXISTS contact_name TEXT;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS contact_phone VARCHAR(30);
ALTER TABLE clients ADD COLUMN IF NOT EXISTS website TEXT;
ALTER TABLE design_reports ADD COLUMN IF NOT EXISTS full_analysis JSONB;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS accepted_by VARCHAR(255);
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS accepted_ip VARCHAR(45);
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS payment_plan VARCHAR(20) DEFAULT 'full';
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS payment_plan_deposit_pi VARCHAR(255);

-- ── Estados de factura y presupuesto que usa el programa ────────────────────
-- «converted» (presupuesto pasado a factura) y «accepted» (presupuesto firmado) faltaban en la restricción.
ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_status_check;
ALTER TABLE invoices ADD CONSTRAINT invoices_status_check CHECK (status IN (
  'draft', 'sent', 'viewed', 'paid', 'partially_paid', 'refunded', 'overdue', 'cancelled', 'converted', 'accepted'
));

-- ── Almacenes de ficheros ───────────────────────────────────────────────────
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('invoices', 'invoices', FALSE, 10485760, ARRAY['application/pdf', 'image/png', 'image/jpeg', 'image/webp'])
ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('logos', 'logos', TRUE, 2097152, ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'])
ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('wa-media', 'wa-media', TRUE, 16777216)
ON CONFLICT (id) DO NOTHING;

-- ── Permisos ────────────────────────────────────────────────────────────────
-- Solo el servidor del programa (service_role) toca las tablas. El navegador únicamente inicia
-- sesión; no lee ni escribe tablas directamente, así que ni «anon» ni «authenticated» tienen acceso.
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL ON ALL TABLES    IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES    TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO service_role;

REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated, PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES    FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated, PUBLIC;

-- Esta regla dejaba a un usuario cambiarse a sí mismo de negocio y de rol.
DROP POLICY IF EXISTS users_update_self ON users;

-- ── Registro de migraciones aplicadas (lo usa el actualizador) ──────────────
CREATE TABLE IF NOT EXISTS schema_migrations (
  name       TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY;

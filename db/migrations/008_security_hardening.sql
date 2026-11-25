-- =====================================================
-- SECURITY HARDENING — habilitar RLS en tablas que lo tenían desactivado
-- y revocar acceso anónimo a tablas sensibles
-- =====================================================

-- ── Control-plane tables (004_control_plane.sql no tenía RLS) ──
-- Estas tablas son solo para el backend (service_role bypasa RLS).
-- Sin políticas = ningún usuario autenticado/anon puede leerlas.

ALTER TABLE IF EXISTS cp_instances              ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS cp_license_verifications  ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS cp_stripe_events          ENABLE ROW LEVEL SECURITY;

-- Sin políticas explícitas: deny-all para anon y authenticated.
-- El backend usa SUPABASE_SERVICE_KEY que bypasa RLS → sigue funcionando.

-- ── design_reports (007_design_reports.sql — por si no estaba aplicado) ──
ALTER TABLE IF EXISTS design_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS design_reports_tenant ON design_reports;
CREATE POLICY design_reports_tenant ON design_reports
  USING (tenant_id = current_tenant_id());

-- ── Revocar acceso anon a todas las tablas del negocio ──────────
-- El backend usa service_role; la app web usa JWT autenticado.
-- La clave anon NO debe tener acceso directo a ninguna tabla.

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;

-- Re-grant solo lo mínimo para que las funciones RPC públicas funcionen
-- (nada de acceso directo a tablas)
GRANT USAGE ON SCHEMA public TO anon;

-- ── Revocar acceso authenticated a tablas de control-plane ──────
REVOKE ALL ON cp_instances             FROM authenticated;
REVOKE ALL ON cp_license_verifications FROM authenticated;
REVOKE ALL ON cp_stripe_events         FROM authenticated;

-- ── Asegurar que webhook_log y audit_log no son escribibles por usuarios ──
DROP POLICY IF EXISTS "webhook_log_insert" ON webhook_log;
DROP POLICY IF EXISTS "audit_log_insert"   ON audit_log;
-- Solo service_role puede insertar en estos logs (ya funciona por bypass).

-- ── Re-verificar que todas las tablas de negocio tienen RLS ─────
ALTER TABLE IF EXISTS tenants           ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS users             ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS clients           ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS projects          ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS invoices          ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS templates         ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS stripe_events     ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS webhook_log       ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS audit_log         ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS invoice_sequences ENABLE ROW LEVEL SECURITY;

-- Seguridad (auditoría 8-dic-2026). Se puede pasar más de una vez.
--
-- El programa lee y escribe con la clave de servicio; el navegador solo usa Supabase para iniciar sesión.
-- Aun así, cualquier usuario con sesión podía hablar directamente con la base de datos (con la clave pública
-- y su sesión) y las reglas antiguas le dejaban, por ejemplo, cambiarse a administrador o leer la llave de
-- Google Calendar guardada en «tenants». Aquí se cierra esa puerta entera: nadie que no sea el servidor
-- puede leer ni escribir tablas.

-- 1. Ni «anon» (sin sesión) ni «authenticated» (con sesión) tienen permisos sobre tablas y contadores.
REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
-- …ni los tendrán las tablas que se creen a partir de ahora.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES    FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated, PUBLIC;

-- 2. Las funciones propias solo las ejecuta el servidor. De paso se fija dónde buscan las tablas
--    (search_path), para que nadie pueda colarles una tabla con el mismo nombre en otro esquema.
DO $$
DECLARE f RECORD;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('current_tenant_id', 'current_user_role', 'auth_tenant_id', 'next_invoice_number',
                        'match_ai_knowledge_fts', 'match_ai_knowledge_semantic', 'claim_ai_reply_slot')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    EXECUTE format('ALTER FUNCTION %s SET search_path = public, extensions', f.sig);
  END LOOP;
END $$;

-- 3. Reglas antiguas (primer esquema) que ya no deben existir: dejaban escribir a cualquier usuario del
--    negocio, sin mirar su rol. Las reglas actuales (002 y siguientes) no se tocan.
DROP POLICY IF EXISTS users_modify   ON users;
DROP POLICY IF EXISTS tenants_select ON tenants;
DROP POLICY IF EXISTS tenants_update ON tenants;
DO $$
DECLARE t TEXT; a TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['templates', 'stripe_events', 'webhook_log', 'audit_log'] LOOP
    FOREACH a IN ARRAY ARRAY['insert', 'update', 'delete'] LOOP
      IF to_regclass('public.' || t) IS NOT NULL THEN
        EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_' || a, t);
      END IF;
    END LOOP;
  END LOOP;
END $$;

-- 4. Tabla de contadores del primer esquema: sin reglas, así que se cierra del todo.
ALTER TABLE IF EXISTS invoice_counters ENABLE ROW LEVEL SECURITY;

-- 5. Comprobación: esta consulta tiene que salir VACÍA (ningún permiso de tabla para anon/authenticated).
SELECT grantee, table_name, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated')
ORDER BY table_name, grantee;

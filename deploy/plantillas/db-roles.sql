-- Contraseña de los usuarios internos de la base de datos de esta instalación.
\set pgpass `echo "$POSTGRES_PASSWORD"`
SET factuign.pgpass TO :'pgpass';
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['authenticator','pgbouncer','supabase_auth_admin','supabase_functions_admin','supabase_storage_admin'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('ALTER USER %I WITH PASSWORD %L', r, current_setting('factuign.pgpass'));
    END IF;
  END LOOP;
END $$;
RESET factuign.pgpass;

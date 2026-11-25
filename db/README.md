# Base de datos (Supabase)

Migraciones SQL para una instancia single-business.

## Aplicar

Opción A — Supabase SQL Editor (rápido):
1. Abre el proyecto en supabase.com → SQL Editor.
2. Ejecuta en orden: `0001_initial_schema.sql`, luego `0002_rls_policies.sql`.

Opción B — Supabase CLI:
```bash
supabase db push   # con los .sql en supabase/migrations/
```

## Notas

- **RLS**: el aislamiento por tenant usa `auth.jwt() -> 'app_metadata' ->> 'tenant_id'`.
  Al crear cada usuario en Supabase Auth hay que guardar su `tenant_id` en `app_metadata`.
- **service_role** (backend) bypassa RLS: lo usan webhooks y jobs.
- **Numeración de facturas**: usar la función `next_invoice_number(tenant_id, type)`
  que incrementa de forma atómica `invoice_counters` (sin condiciones de carrera).
- **Storage**: bucket privado `invoices`; ruta `={tenant_id}/{invoice_id}.pdf`.

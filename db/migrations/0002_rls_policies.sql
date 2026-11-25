-- ════════════════════════════════════════════════════════════════
-- factuIGN — Row-Level Security (PRD RT-002) + Storage
-- Aislamiento por tenant. El JWT del usuario lleva su tenant_id en
-- app_metadata, expuesto vía auth.jwt() -> 'app_metadata' ->> 'tenant_id'.
-- ════════════════════════════════════════════════════════════════

-- Helper: tenant_id del usuario autenticado (desde el JWT)
create or replace function auth_tenant_id()
returns uuid as $$
  select nullif(
    coalesce(
      auth.jwt() -> 'app_metadata' ->> 'tenant_id',
      auth.jwt() ->> 'tenant_id'
    ), ''
  )::uuid;
$$ language sql stable;

-- Habilitar RLS en todas las tablas de negocio
alter table tenants       enable row level security;
alter table users         enable row level security;
alter table clients       enable row level security;
alter table projects      enable row level security;
alter table templates     enable row level security;
alter table invoices      enable row level security;
alter table stripe_events enable row level security;
alter table webhook_log   enable row level security;
alter table audit_log     enable row level security;

-- Macro de políticas por tenant (SELECT/INSERT/UPDATE/DELETE)
-- tenants: el usuario solo ve/edita su propio tenant
create policy tenants_select on tenants for select
  using (id = auth_tenant_id());
create policy tenants_update on tenants for update
  using (id = auth_tenant_id());

-- users
create policy users_select on users for select
  using (tenant_id = auth_tenant_id());
create policy users_modify on users for all
  using (tenant_id = auth_tenant_id())
  with check (tenant_id = auth_tenant_id());

-- Tablas estándar por tenant
do $$
declare t text;
begin
  foreach t in array array['clients','projects','templates','invoices','stripe_events','webhook_log','audit_log']
  loop
    execute format($f$
      create policy %1$s_select on %1$s for select using (tenant_id = auth_tenant_id());
      create policy %1$s_insert on %1$s for insert with check (tenant_id = auth_tenant_id());
      create policy %1$s_update on %1$s for update using (tenant_id = auth_tenant_id());
      create policy %1$s_delete on %1$s for delete using (tenant_id = auth_tenant_id());
    $f$, t);
  end loop;
end $$;

-- NOTA: el backend usa service_role (bypassa RLS) para webhooks y jobs.
-- El frontend usa el JWT del usuario, sujeto a estas políticas.

-- ── Storage: bucket privado para PDFs de facturas ──────────────
insert into storage.buckets (id, name, public)
  values ('invoices', 'invoices', false)
  on conflict (id) do nothing;

-- Acceso a objetos del bucket restringido por tenant (primer segmento del path = tenant_id)
create policy "invoices_read_own_tenant"
  on storage.objects for select
  using (
    bucket_id = 'invoices'
    and (storage.foldername(name))[1] = auth_tenant_id()::text
  );

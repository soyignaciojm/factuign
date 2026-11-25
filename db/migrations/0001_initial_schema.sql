-- ════════════════════════════════════════════════════════════════
-- factuIGN — Migración inicial (PRD §9)
-- Esquema para una instancia single-business sobre Supabase/PostgreSQL
-- ════════════════════════════════════════════════════════════════

create extension if not exists "uuid-ossp";

-- ── ENUMS ──────────────────────────────────────────────────────
create type project_status as enum ('draft', 'active', 'completed', 'cancelled');
create type project_source as enum ('systeme_io', 'manual', 'email');
create type document_type  as enum ('invoice', 'presupuesto');
create type invoice_status as enum (
  'draft', 'sent', 'viewed', 'paid', 'partially_paid', 'refunded', 'overdue', 'cancelled'
);
create type ycloud_status  as enum ('pending', 'sent', 'delivered', 'read', 'failed');
create type webhook_source as enum ('systeme_io', 'stripe', 'ycloud');
create type webhook_status as enum ('pending', 'success', 'failed');
create type user_role      as enum ('admin', 'user', 'viewer');
create type audit_action   as enum ('create', 'update', 'delete', 'view');

-- ── TRIGGER updated_at ─────────────────────────────────────────
create or replace function set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

-- ── tenants (el negocio de esta instancia: una sola fila) ──────
create table tenants (
  id uuid primary key default uuid_generate_v4(),
  name varchar not null,
  logo_url varchar,
  nif_cif varchar,
  business_address varchar,
  bank_info jsonb,
  primary_color varchar not null default '#3333FF',
  secondary_color varchar,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_tenants_updated before update on tenants
  for each row execute function set_updated_at();

-- ── users (perfil de aplicación; id = auth.users.id) ───────────
create table users (
  id uuid primary key references auth.users(id) on delete cascade,
  tenant_id uuid not null references tenants(id) on delete cascade,
  email varchar not null,
  full_name varchar,
  role user_role not null default 'user',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_users_tenant on users(tenant_id);
create trigger trg_users_updated before update on users
  for each row execute function set_updated_at();

-- ── clients ────────────────────────────────────────────────────
create table clients (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name varchar not null,
  email varchar not null,
  phone_whatsapp varchar,
  company varchar,
  nif_cif varchar,
  address text,
  city varchar,
  country varchar,
  custom_data jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_clients_tenant_id on clients(tenant_id);
create index idx_clients_email on clients(email);
create unique index idx_clients_tenant_email on clients(tenant_id, email);
create trigger trg_clients_updated before update on clients
  for each row execute function set_updated_at();

-- ── projects ───────────────────────────────────────────────────
create table projects (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  client_id uuid not null references clients(id) on delete restrict,
  name varchar not null,
  description text,
  status project_status not null default 'draft',
  total_amount numeric(10,2) not null default 0,
  currency varchar not null default 'EUR',
  sections jsonb not null default '[]'::jsonb,
  source project_source not null default 'manual',
  systeme_io_lead_id varchar,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_projects_tenant_id on projects(tenant_id);
create index idx_projects_client_id on projects(client_id);
create index idx_projects_status on projects(status);
create trigger trg_projects_updated before update on projects
  for each row execute function set_updated_at();

-- ── templates ──────────────────────────────────────────────────
create table templates (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name varchar not null,
  type document_type not null,
  html_content text not null default '',
  ycloud_id varchar,
  ycloud_name varchar,
  logo_url varchar,
  colors jsonb,
  variables jsonb not null default '[]'::jsonb,
  version integer not null default 1,
  is_active boolean not null default true,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_templates_tenant_id on templates(tenant_id);
create index idx_templates_type on templates(type);
create trigger trg_templates_updated before update on templates
  for each row execute function set_updated_at();

-- ── invoices ───────────────────────────────────────────────────
create table invoices (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  project_id uuid references projects(id) on delete set null,
  client_id uuid not null references clients(id) on delete restrict,
  invoice_number varchar not null,
  type document_type not null,
  status invoice_status not null default 'draft',
  amount numeric(10,2) not null default 0,
  currency varchar not null default 'EUR',
  stripe_payment_intent_id varchar,
  pdf_url varchar,
  template_id uuid references templates(id) on delete set null,
  ycloud_template_id varchar,
  ycloud_message_id varchar,
  ycloud_status ycloud_status,
  sent_at timestamptz,
  paid_at timestamptz,
  viewed_at timestamptz,
  due_date timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index idx_invoices_tenant_number on invoices(tenant_id, invoice_number);
create index idx_invoices_tenant_id on invoices(tenant_id);
create index idx_invoices_status on invoices(status);
create index idx_invoices_client_id on invoices(client_id);
create index idx_invoices_stripe_intent on invoices(stripe_payment_intent_id);
create trigger trg_invoices_updated before update on invoices
  for each row execute function set_updated_at();

-- ── stripe_events ──────────────────────────────────────────────
create table stripe_events (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid references tenants(id) on delete cascade,
  stripe_event_id varchar not null,
  event_type varchar not null,
  invoice_id uuid references invoices(id) on delete set null,
  client_id uuid references clients(id) on delete set null,
  amount numeric(10,2),
  currency varchar,
  payload jsonb not null,
  processed boolean not null default false,
  processed_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index idx_stripe_events_id on stripe_events(stripe_event_id);
create index idx_stripe_events_tenant on stripe_events(tenant_id);
create index idx_stripe_events_invoice on stripe_events(invoice_id);

-- ── webhook_log ────────────────────────────────────────────────
create table webhook_log (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid references tenants(id) on delete cascade,
  source webhook_source not null,
  webhook_type varchar,
  payload jsonb not null,
  signature varchar,
  is_valid_signature boolean not null default false,
  status webhook_status not null default 'pending',
  error_message text,
  retries integer not null default 0,
  next_retry_at timestamptz,
  created_at timestamptz not null default now(),
  processed_at timestamptz
);
create index idx_webhook_log_tenant on webhook_log(tenant_id);
create index idx_webhook_log_source on webhook_log(source);
create index idx_webhook_log_status on webhook_log(status);

-- ── audit_log ──────────────────────────────────────────────────
create table audit_log (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid references tenants(id) on delete cascade,
  user_id uuid references users(id) on delete set null,
  action audit_action not null,
  table_name varchar not null,
  record_id varchar,
  old_data jsonb,
  new_data jsonb,
  ip_address inet,
  user_agent varchar,
  created_at timestamptz not null default now()
);
create index idx_audit_log_tenant on audit_log(tenant_id);
create index idx_audit_log_table_record on audit_log(table_name, record_id);
create index idx_audit_log_created on audit_log(created_at);

-- ── Numeración secuencial de facturas (atómica) ────────────────
-- Contador por (tenant, año, tipo). Garantiza unicidad sin condiciones de carrera.
create table invoice_counters (
  tenant_id uuid not null references tenants(id) on delete cascade,
  year integer not null,
  type document_type not null,
  last_number integer not null default 0,
  primary key (tenant_id, year, type)
);

-- Devuelve el siguiente número formateado (p.ej. FAC-2026-001 / PRE-2026-001)
create or replace function next_invoice_number(p_tenant uuid, p_type document_type)
returns varchar as $$
declare
  v_year integer := extract(year from now())::int;
  v_num integer;
  v_prefix varchar;
begin
  insert into invoice_counters(tenant_id, year, type, last_number)
    values (p_tenant, v_year, p_type, 1)
  on conflict (tenant_id, year, type)
    do update set last_number = invoice_counters.last_number + 1
  returning last_number into v_num;

  v_prefix := case when p_type = 'invoice' then 'FAC' else 'PRE' end;
  return v_prefix || '-' || v_year || '-' || lpad(v_num::text, 3, '0');
end;
$$ language plpgsql;

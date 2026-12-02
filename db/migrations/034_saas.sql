-- Instalaciones de clientes del programa (pruebas de 14 días y suscripciones).
-- Cada fila es una instalación independiente que vive en el servidor de instalaciones.
-- Solo las toca el servidor (service role): RLS activado y sin políticas.

CREATE TABLE IF NOT EXISTS saas_instances (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),   -- también es el INSTANCE_ID de su licencia
  tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  slug                    TEXT NOT NULL UNIQUE,
  status                  TEXT NOT NULL DEFAULT 'pending_verification'
                          CHECK (status IN ('pending_verification','waiting','provisioning','trial','active','suspended','expired','deleting','deleted','failed')),
  -- Datos del titular. Se vacían al borrar la instalación; solo queda la huella del correo.
  name                    TEXT,
  company                 TEXT,
  email                   TEXT,
  phone                   TEXT,
  email_hash              TEXT NOT NULL UNIQUE,
  email_domain            TEXT,
  -- Alta
  verify_token_hash       TEXT,
  verify_expires_at       TIMESTAMPTZ,
  consent_at              TIMESTAMPTZ,
  consent_ip              TEXT,
  consent_text            TEXT,
  marketing               BOOLEAN NOT NULL DEFAULT false,
  source                  TEXT NOT NULL DEFAULT 'form',
  -- Instalación
  url                     TEXT,
  provision_error         TEXT,
  ready_at                TIMESTAMPTZ,
  stopped                 BOOLEAN NOT NULL DEFAULT false,
  -- Licencia
  license_key             TEXT,
  license_kind            TEXT CHECK (license_kind IN ('trial','subscription')),
  license_valid_until     TIMESTAMPTZ,
  trial_ends_at           TIMESTAMPTZ,
  delete_after            TIMESTAMPTZ,
  suspended_reason        TEXT,
  -- Avisos enviados: { "7": fecha, "3": fecha, "1": fecha, "expired": fecha }
  notices                 JSONB NOT NULL DEFAULT '{}'::jsonb,
  delete_warned_at        TIMESTAMPTZ,
  -- Cobro
  client_id               UUID REFERENCES clients(id) ON DELETE SET NULL,
  stripe_customer_id      TEXT,
  stripe_subscription_id  TEXT,
  -- Borrado
  deleted_at              TIMESTAMPTZ,
  deletion_report         JSONB,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS saas_instances_status ON saas_instances (status);
CREATE INDEX IF NOT EXISTS saas_instances_subscription ON saas_instances (stripe_subscription_id) WHERE stripe_subscription_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS saas_instances_customer ON saas_instances (stripe_customer_id) WHERE stripe_customer_id IS NOT NULL;
ALTER TABLE saas_instances ENABLE ROW LEVEL SECURITY;

-- Historial de cada instalación (altas, avisos, accesos del proveedor, pagos, borrado).
CREATE TABLE IF NOT EXISTS saas_events (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  instance_id  UUID NOT NULL REFERENCES saas_instances(id) ON DELETE CASCADE,
  type         TEXT NOT NULL,
  detail       JSONB NOT NULL DEFAULT '{}'::jsonb,
  actor        TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS saas_events_instance ON saas_events (instance_id, created_at DESC);
ALTER TABLE saas_events ENABLE ROW LEVEL SECURITY;

-- Cuotas cobradas. La restricción de unicidad evita facturar dos veces el mismo cobro.
CREATE TABLE IF NOT EXISTS saas_payments (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id        UUID NOT NULL REFERENCES saas_instances(id) ON DELETE CASCADE,
  stripe_invoice_id  TEXT NOT NULL UNIQUE,
  invoice_id         UUID REFERENCES invoices(id) ON DELETE SET NULL,
  amount             NUMERIC(12,2) NOT NULL DEFAULT 0,
  currency           TEXT NOT NULL DEFAULT 'EUR',
  period_end         TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS saas_payments_instance ON saas_payments (instance_id, created_at DESC);
ALTER TABLE saas_payments ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON saas_instances, saas_events, saas_payments FROM anon, authenticated;

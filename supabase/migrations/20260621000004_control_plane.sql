-- =====================================================
-- factuIGN — Control Plane Tables
-- Gestiona instancias, licencias y suscripciones
-- =====================================================

CREATE TABLE IF NOT EXISTS cp_instances (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name              VARCHAR(255) NOT NULL,          -- nombre del negocio cliente
  owner_email       VARCHAR(255) NOT NULL,           -- email del contacto
  app_url           VARCHAR(500),                    -- URL de la instancia
  tenant_id         UUID,                            -- tenant_id en esa instancia
  plan              VARCHAR(50) DEFAULT 'starter'
                      CHECK (plan IN ('starter','professional','enterprise')),
  status            VARCHAR(20) DEFAULT 'active'
                      CHECK (status IN ('active','suspended','cancelled','trial')),
  stripe_customer_id       VARCHAR(100),
  stripe_subscription_id   VARCHAR(100),
  stripe_subscription_status VARCHAR(50),
  license_key       TEXT,                            -- JWT firmado RS256
  license_issued_at TIMESTAMPTZ,
  license_valid_until TIMESTAMPTZ,
  trial_ends_at     TIMESTAMPTZ,
  notes             TEXT,
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cp_instances_email  ON cp_instances(owner_email);
CREATE INDEX IF NOT EXISTS idx_cp_instances_stripe ON cp_instances(stripe_subscription_id) WHERE stripe_subscription_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cp_instances_status ON cp_instances(status);

CREATE TABLE IF NOT EXISTS cp_license_verifications (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id UUID NOT NULL REFERENCES cp_instances(id) ON DELETE CASCADE,
  verified_at TIMESTAMPTZ DEFAULT NOW(),
  ip_address  INET,
  status      VARCHAR(20) DEFAULT 'valid'
);

CREATE TABLE IF NOT EXISTS cp_stripe_events (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stripe_event_id VARCHAR(100) UNIQUE NOT NULL,
  event_type      VARCHAR(100) NOT NULL,
  instance_id     UUID REFERENCES cp_instances(id),
  payload         JSONB NOT NULL,
  processed       BOOLEAN DEFAULT FALSE,
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

-- =====================================================
-- CRM — Broadcasts (envío masivo con plantillas + tracking)
-- Puerto de wacrm 001/003/005 (contadores incrementales forward-only)
-- =====================================================

CREATE TABLE IF NOT EXISTS broadcasts (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name                TEXT NOT NULL,
  template_name       TEXT NOT NULL,
  template_language   TEXT NOT NULL DEFAULT 'es_ES',
  template_variables  JSONB,
  audience_filter     JSONB,
  scheduled_at        TIMESTAMPTZ, -- reservado, sin disparador (paridad con wacrm — dead schema allí también)
  status              TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'sending', 'sent', 'failed')),
  total_recipients    INT DEFAULT 0,
  sent_count          INT DEFAULT 0,
  delivered_count     INT DEFAULT 0,
  read_count          INT DEFAULT 0,
  replied_count       INT DEFAULT 0,
  failed_count        INT DEFAULT 0,
  created_at          TIMESTAMPTZ DEFAULT NOW(),
  updated_at          TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_broadcasts_tenant ON broadcasts(tenant_id);

CREATE TABLE IF NOT EXISTS broadcast_recipients (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  broadcast_id         UUID NOT NULL REFERENCES broadcasts(id) ON DELETE CASCADE,
  client_id            UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  status               TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'delivered', 'read', 'replied', 'failed')),
  whatsapp_message_id  TEXT,
  sent_at              TIMESTAMPTZ,
  delivered_at         TIMESTAMPTZ,
  read_at              TIMESTAMPTZ,
  replied_at           TIMESTAMPTZ,
  error_message        TEXT,
  created_at           TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_broadcast_recipients_wamid
  ON broadcast_recipients(whatsapp_message_id) WHERE whatsapp_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_broadcast_recipients_broadcast_status ON broadcast_recipients(broadcast_id, status);

-- =====================================================
-- Trigger de contadores incrementales (escalera forward-only)
-- =====================================================
CREATE OR REPLACE FUNCTION _bcast_bump(bid UUID, col TEXT, delta INT)
RETURNS VOID AS $$
BEGIN
  EXECUTE format(
    'UPDATE broadcasts SET %I = GREATEST(0, %I + $1), updated_at = NOW() WHERE id = $2',
    col, col
  ) USING delta, bid;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION _bcast_cols_for_status(s TEXT)
RETURNS TEXT[] AS $$
BEGIN
  IF s = 'pending'   THEN RETURN ARRAY[]::TEXT[]; END IF;
  IF s = 'sent'      THEN RETURN ARRAY['sent_count']; END IF;
  IF s = 'delivered' THEN RETURN ARRAY['sent_count', 'delivered_count']; END IF;
  IF s = 'read'      THEN RETURN ARRAY['sent_count', 'delivered_count', 'read_count']; END IF;
  IF s = 'replied'   THEN RETURN ARRAY['sent_count', 'delivered_count', 'read_count', 'replied_count']; END IF;
  IF s = 'failed'    THEN RETURN ARRAY['failed_count']; END IF;
  RETURN ARRAY[]::TEXT[];
END;
$$ LANGUAGE plpgsql IMMUTABLE;

CREATE OR REPLACE FUNCTION broadcast_recipient_aggregate_trigger()
RETURNS TRIGGER AS $$
DECLARE
  old_cols TEXT[];
  new_cols TEXT[];
  c TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    new_cols := _bcast_cols_for_status(NEW.status);
    FOREACH c IN ARRAY new_cols LOOP
      PERFORM _bcast_bump(NEW.broadcast_id, c, 1);
    END LOOP;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    old_cols := _bcast_cols_for_status(OLD.status);
    FOREACH c IN ARRAY old_cols LOOP
      PERFORM _bcast_bump(OLD.broadcast_id, c, -1);
    END LOOP;
    RETURN OLD;
  END IF;

  IF OLD.status IS DISTINCT FROM NEW.status THEN
    old_cols := _bcast_cols_for_status(OLD.status);
    new_cols := _bcast_cols_for_status(NEW.status);
    FOREACH c IN ARRAY old_cols LOOP
      PERFORM _bcast_bump(NEW.broadcast_id, c, -1);
    END LOOP;
    FOREACH c IN ARRAY new_cols LOOP
      PERFORM _bcast_bump(NEW.broadcast_id, c, 1);
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS broadcast_recipients_aggregate ON broadcast_recipients;
CREATE TRIGGER broadcast_recipients_aggregate
AFTER INSERT OR UPDATE OR DELETE ON broadcast_recipients
FOR EACH ROW EXECUTE FUNCTION broadcast_recipient_aggregate_trigger();

-- Red de seguridad: recalcular desde cero si los contadores derivan.
CREATE OR REPLACE FUNCTION recompute_broadcast_counts(bid UUID)
RETURNS VOID AS $$
BEGIN
  UPDATE broadcasts b SET
    sent_count      = agg.sent_count,
    delivered_count = agg.delivered_count,
    read_count      = agg.read_count,
    replied_count   = agg.replied_count,
    failed_count    = agg.failed_count,
    updated_at      = NOW()
  FROM (
    SELECT
      COUNT(*) FILTER (WHERE status IN ('sent', 'delivered', 'read', 'replied')) AS sent_count,
      COUNT(*) FILTER (WHERE status IN ('delivered', 'read', 'replied'))         AS delivered_count,
      COUNT(*) FILTER (WHERE status IN ('read', 'replied'))                     AS read_count,
      COUNT(*) FILTER (WHERE status = 'replied')                                AS replied_count,
      COUNT(*) FILTER (WHERE status = 'failed')                                 AS failed_count
    FROM broadcast_recipients WHERE broadcast_id = bid
  ) agg
  WHERE b.id = bid;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- =====================================================
-- RLS
-- =====================================================
ALTER TABLE broadcasts           ENABLE ROW LEVEL SECURITY;
ALTER TABLE broadcast_recipients ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "broadcasts_select" ON broadcasts;
CREATE POLICY "broadcasts_select" ON broadcasts FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "broadcasts_write" ON broadcasts;
CREATE POLICY "broadcasts_write" ON broadcasts FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

DROP POLICY IF EXISTS "broadcast_recipients_select" ON broadcast_recipients;
CREATE POLICY "broadcast_recipients_select" ON broadcast_recipients FOR SELECT
  USING (EXISTS (SELECT 1 FROM broadcasts b WHERE b.id = broadcast_id AND b.tenant_id = current_tenant_id()));

-- Sin política de escritura de cliente: los recipients los gestiona SUPABASE_ADMIN (motor de envío + webhooks).

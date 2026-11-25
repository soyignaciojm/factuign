-- =====================================================
-- WHATSAPP INBOX — reconciliación de schema
-- Estas tablas ya existían en producción (creadas a mano en Supabase);
-- este archivo las versiona con IF NOT EXISTS para no perder datos.
-- =====================================================

-- Rol 'agent' (agente de venta/soporte del CRM) — ver apps/instance/src/modules/auth/types.ts
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('admin', 'user', 'viewer', 'agent'));

CREATE TABLE IF NOT EXISTS whatsapp_conversations (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  client_id         UUID REFERENCES clients(id) ON DELETE SET NULL,
  phone             VARCHAR(30) NOT NULL,
  last_message      TEXT,
  last_message_at   TIMESTAMPTZ,
  unread_count      INT NOT NULL DEFAULT 0,
  ai_agent_enabled  BOOLEAN NOT NULL DEFAULT false,
  created_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_wa_conv_tenant_phone ON whatsapp_conversations(tenant_id, phone);
CREATE INDEX IF NOT EXISTS idx_wa_conv_client ON whatsapp_conversations(client_id) WHERE client_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS whatsapp_messages (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  conversation_id    UUID NOT NULL REFERENCES whatsapp_conversations(id) ON DELETE CASCADE,
  client_id          UUID REFERENCES clients(id) ON DELETE SET NULL,
  direction          VARCHAR(10) NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  content            TEXT,
  template_name      VARCHAR(255),
  message_type       VARCHAR(20) NOT NULL DEFAULT 'text',
  status             VARCHAR(20) NOT NULL DEFAULT 'sent',
  ycloud_message_id  VARCHAR(255),
  media_url          TEXT,
  media_mime_type    VARCHAR(100),
  created_at         TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wa_msg_conv ON whatsapp_messages(conversation_id);
CREATE INDEX IF NOT EXISTS idx_wa_msg_ycloud_id ON whatsapp_messages(ycloud_message_id) WHERE ycloud_message_id IS NOT NULL;

-- =====================================================
-- Añadir columnas de medios si las tablas ya existían sin ellas
-- =====================================================
ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS media_url TEXT;
ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS media_mime_type VARCHAR(100);

-- =====================================================
-- RLS (mismo patrón que db/migrations/002_rls_policies.sql)
-- =====================================================
ALTER TABLE whatsapp_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_messages      ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "wa_conversations_select" ON whatsapp_conversations;
CREATE POLICY "wa_conversations_select" ON whatsapp_conversations FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "wa_conversations_insert" ON whatsapp_conversations;
CREATE POLICY "wa_conversations_insert" ON whatsapp_conversations FOR INSERT
  WITH CHECK (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

DROP POLICY IF EXISTS "wa_conversations_update" ON whatsapp_conversations;
CREATE POLICY "wa_conversations_update" ON whatsapp_conversations FOR UPDATE
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

DROP POLICY IF EXISTS "wa_conversations_delete" ON whatsapp_conversations;
CREATE POLICY "wa_conversations_delete" ON whatsapp_conversations FOR DELETE
  USING (tenant_id = current_tenant_id() AND current_user_role() = 'admin');

DROP POLICY IF EXISTS "wa_messages_select" ON whatsapp_messages;
CREATE POLICY "wa_messages_select" ON whatsapp_messages FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "wa_messages_insert" ON whatsapp_messages;
CREATE POLICY "wa_messages_insert" ON whatsapp_messages FOR INSERT
  WITH CHECK (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

DROP POLICY IF EXISTS "wa_messages_update" ON whatsapp_messages;
CREATE POLICY "wa_messages_update" ON whatsapp_messages FOR UPDATE
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

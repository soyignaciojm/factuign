-- =====================================================
-- CRM — Base de conocimiento IA (RAG) + API pública (api_keys)
-- Puerto de wacrm 029_ai_reply.sql / 030_ai_knowledge.sql / 026_api_keys.sql
-- =====================================================

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS ai_knowledge_documents (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  content     TEXT NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_knowledge_chunks (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id   UUID NOT NULL REFERENCES ai_knowledge_documents(id) ON DELETE CASCADE,
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  chunk_index   INT NOT NULL,
  content       TEXT NOT NULL,
  fts           tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED,
  embedding     vector(1536)
);
CREATE INDEX IF NOT EXISTS idx_ai_chunks_fts ON ai_knowledge_chunks USING GIN(fts);
CREATE INDEX IF NOT EXISTS idx_ai_chunks_embedding ON ai_knowledge_chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS idx_ai_chunks_tenant ON ai_knowledge_chunks(tenant_id);

CREATE OR REPLACE FUNCTION match_ai_knowledge_fts(p_tenant_id UUID, p_query TEXT, p_match_count INT)
RETURNS TABLE(id UUID, content TEXT) AS $$
  SELECT id, content FROM ai_knowledge_chunks
  WHERE tenant_id = p_tenant_id AND fts @@ plainto_tsquery('simple', p_query)
  ORDER BY ts_rank(fts, plainto_tsquery('simple', p_query)) DESC
  LIMIT p_match_count
$$ LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION match_ai_knowledge_semantic(p_tenant_id UUID, p_query_embedding TEXT, p_match_count INT)
RETURNS TABLE(id UUID, content TEXT) AS $$
  SELECT id, content FROM ai_knowledge_chunks
  WHERE tenant_id = p_tenant_id AND embedding IS NOT NULL
  ORDER BY embedding <=> p_query_embedding::vector(1536)
  LIMIT p_match_count
$$ LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION match_ai_knowledge_fts(UUID, TEXT, INT) FROM PUBLIC;
REVOKE ALL ON FUNCTION match_ai_knowledge_semantic(UUID, TEXT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION match_ai_knowledge_fts(UUID, TEXT, INT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION match_ai_knowledge_semantic(UUID, TEXT, INT) TO authenticated, service_role;

-- =====================================================
-- Control del auto-reply (límite por conversación + sticky handoff)
-- =====================================================
ALTER TABLE whatsapp_conversations ADD COLUMN IF NOT EXISTS ai_autoreply_disabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE whatsapp_conversations ADD COLUMN IF NOT EXISTS ai_reply_count INT NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION claim_ai_reply_slot(p_conversation_id UUID, p_max_replies INT)
RETURNS BOOLEAN AS $$
  UPDATE whatsapp_conversations SET ai_reply_count = ai_reply_count + 1
  WHERE id = p_conversation_id AND ai_reply_count < p_max_replies
  RETURNING true
$$ LANGUAGE SQL SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION claim_ai_reply_slot(UUID, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION claim_ai_reply_slot(UUID, INT) TO service_role;

-- =====================================================
-- API pública — api_keys
-- =====================================================
CREATE TABLE IF NOT EXISTS api_keys (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  key_prefix     TEXT NOT NULL,
  key_hash       TEXT NOT NULL UNIQUE,
  scopes         TEXT[] NOT NULL DEFAULT '{}',
  last_used_at   TIMESTAMPTZ,
  expires_at     TIMESTAMPTZ,
  revoked_at     TIMESTAMPTZ,
  created_at     TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_api_keys_tenant ON api_keys(tenant_id);

-- =====================================================
-- RLS
-- =====================================================
ALTER TABLE ai_knowledge_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_knowledge_chunks    ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_keys               ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_knowledge_documents_select" ON ai_knowledge_documents;
CREATE POLICY "ai_knowledge_documents_select" ON ai_knowledge_documents FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "ai_knowledge_documents_write" ON ai_knowledge_documents;
CREATE POLICY "ai_knowledge_documents_write" ON ai_knowledge_documents FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user', 'agent'));

DROP POLICY IF EXISTS "ai_knowledge_chunks_select" ON ai_knowledge_chunks;
CREATE POLICY "ai_knowledge_chunks_select" ON ai_knowledge_chunks FOR SELECT
  USING (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS "api_keys_select" ON api_keys;
CREATE POLICY "api_keys_select" ON api_keys FOR SELECT
  USING (tenant_id = current_tenant_id() AND current_user_role() = 'admin');

DROP POLICY IF EXISTS "api_keys_write" ON api_keys;
CREATE POLICY "api_keys_write" ON api_keys FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() = 'admin');

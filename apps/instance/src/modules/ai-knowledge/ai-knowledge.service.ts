import { Injectable, Inject, Logger, BadRequestException, NotFoundException } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { chunkText } from './ai-knowledge-chunk.util';
import { embedTexts, toVectorLiteral } from './ai-knowledge-embeddings.util';
import { trackAi } from '../costs/track';

@Injectable()
export class AiKnowledgeService {
  private readonly logger = new Logger(AiKnowledgeService.name);

  constructor(@Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient) {}

  private get openaiKey(): string | undefined {
    return process.env.OPENAI_API_KEY;
  }

  async list(tenantId: string) {
    const { data, error } = await this.sb.from('ai_knowledge_documents').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false });
    if (error) throw new BadRequestException(error.message);
    return data ?? [];
  }

  async get(tenantId: string, id: string) {
    const { data, error } = await this.sb.from('ai_knowledge_documents').select('*').eq('id', id).eq('tenant_id', tenantId).single();
    if (error || !data) throw new NotFoundException(`document #${id} not found`);
    return data;
  }

  async create(tenantId: string, title: string, content: string) {
    const { data, error } = await this.sb.from('ai_knowledge_documents').insert({ tenant_id: tenantId, title, content }).select().single();
    if (error) throw new BadRequestException(error.message);
    const warning = await this.ingestDocument(tenantId, data.id, content);
    return { ...data, warning };
  }

  async update(tenantId: string, id: string, patch: { title?: string; content?: string }) {
    const { data, error } = await this.sb.from('ai_knowledge_documents')
      .update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id).eq('tenant_id', tenantId).select().single();
    if (error) throw new BadRequestException(error.message);
    if (!data) throw new NotFoundException(`document #${id} not found`);
    let warning: string | undefined;
    if (patch.content) warning = await this.ingestDocument(tenantId, id, patch.content);
    return { ...data, warning };
  }

  async remove(tenantId: string, id: string) {
    const { error } = await this.sb.from('ai_knowledge_documents').delete().eq('id', id).eq('tenant_id', tenantId);
    if (error) throw new BadRequestException(error.message);
  }

  /* ── Configuración del agente IA de WhatsApp ─────────────────── */
  private static readonly AGENT_SETTINGS_COLS =
    'ai_agent_custom_prompt, ai_agent_use_name, ai_agent_use_billing_status, ai_agent_use_knowledge_base, ai_agent_max_replies, ai_agent_objectives, ai_agent_business_type, ai_agent_setup_completed, ai_agent_capture_fields, agent_followup_enabled, agent_followup_steps';

  async getAgentSettings(tenantId: string) {
    const { data, error } = await this.sb.from('tenants')
      .select(AiKnowledgeService.AGENT_SETTINGS_COLS)
      .eq('id', tenantId).single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async updateAgentSettings(tenantId: string, patch: {
    ai_agent_custom_prompt?: string | null;
    ai_agent_use_name?: boolean;
    ai_agent_use_billing_status?: boolean;
    ai_agent_use_knowledge_base?: boolean;
    ai_agent_max_replies?: number;
    ai_agent_objectives?: string[];
    ai_agent_business_type?: string | null;
    ai_agent_setup_completed?: boolean;
    ai_agent_capture_fields?: string[];
    agent_followup_enabled?: boolean;
    agent_followup_steps?: { delay_hours: number; template_name: string }[];
  }) {
    // Solo se guardan los ajustes del agente: lo demás que venga en la petición se descarta, para que
    // por aquí no se pueda escribir otra columna de la empresa (datos bancarios, calendario, correo…).
    const allowed = new Set(AiKnowledgeService.AGENT_SETTINGS_COLS.split(',').map(c => c.trim()));
    const clean = Object.fromEntries(Object.entries(patch ?? {}).filter(([k]) => allowed.has(k)));
    if (!Object.keys(clean).length) return this.getAgentSettings(tenantId);
    const { data, error } = await this.sb.from('tenants')
      .update(clean).eq('id', tenantId)
      .select(AiKnowledgeService.AGENT_SETTINGS_COLS)
      .single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async reindexAll(tenantId: string) {
    const docs = await this.list(tenantId);
    const warnings: string[] = [];
    for (const doc of docs) {
      const warning = await this.ingestDocument(tenantId, doc.id, doc.content);
      if (warning) warnings.push(`${doc.title}: ${warning}`);
    }
    return { reindexed: docs.length, warnings };
  }

  /** Puerto de wacrm ingestDocument() — borra chunks previos, re-chunkea, embebe si hay OPENAI_API_KEY. */
  private async ingestDocument(tenantId: string, documentId: string, content: string): Promise<string | undefined> {
    const chunks = chunkText(content);
    await this.sb.from('ai_knowledge_chunks').delete().eq('document_id', documentId);
    if (chunks.length === 0) return undefined;

    let embeddings: number[][] | null = null;
    let embedError: string | undefined;
    if (this.openaiKey) {
      try {
        embeddings = await embedTexts(this.openaiKey, chunks);
        trackAi({ kind: 'conocimiento', model: 'text-embedding-3-small', chars: chunks.join('').length, tenantId });
      } catch (err: any) {
        embedError = err.message;
        this.logger.error(`embed failed: ${err.message}`);
      }
    }

    const rows = chunks.map((c, i) => ({
      document_id: documentId, tenant_id: tenantId, chunk_index: i, content: c,
      embedding: embeddings ? toVectorLiteral(embeddings[i]) : null,
    }));
    const { error } = await this.sb.from('ai_knowledge_chunks').insert(rows);
    if (error) throw new BadRequestException(error.message);

    return embedError ? `Indexado semántico falló (${embedError}) — la búsqueda léxica sigue funcionando.` : undefined;
  }

  /** Retrieval híbrido: semántico (si hay OPENAI_API_KEY) + relleno léxico. Nunca lanza — degrada a []. */
  async retrieveKnowledge(tenantId: string, queryText: string, k = 5): Promise<string[]> {
    const query = queryText.trim();
    if (!query || k <= 0) return [];

    try {
      const { count, error } = await this.sb.from('ai_knowledge_chunks').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId);
      if (error || !count) return [];
    } catch {
      return [];
    }

    const picked = new Map<string, string>();

    if (this.openaiKey) {
      try {
        const [queryEmbedding] = await embedTexts(this.openaiKey, [query]);
        trackAi({ kind: 'conocimiento', model: 'text-embedding-3-small', chars: query.length });
        if (queryEmbedding) {
          const { data, error } = await this.sb.rpc('match_ai_knowledge_semantic', {
            p_tenant_id: tenantId, p_query_embedding: toVectorLiteral(queryEmbedding), p_match_count: k,
          });
          if (!error && Array.isArray(data)) for (const row of data) picked.set(row.id, row.content);
        }
      } catch (err: any) {
        this.logger.error(`semantic retrieval failed, falling back to FTS: ${err.message}`);
      }
    }

    if (picked.size < k) {
      try {
        const { data, error } = await this.sb.rpc('match_ai_knowledge_fts', { p_tenant_id: tenantId, p_query: query, p_match_count: k });
        if (!error && Array.isArray(data)) {
          for (const row of data) {
            if (picked.size >= k) break;
            if (!picked.has(row.id)) picked.set(row.id, row.content);
          }
        }
      } catch (err: any) {
        this.logger.error(`lexical retrieval failed: ${err.message}`);
      }
    }

    return Array.from(picked.values()).slice(0, k);
  }
}

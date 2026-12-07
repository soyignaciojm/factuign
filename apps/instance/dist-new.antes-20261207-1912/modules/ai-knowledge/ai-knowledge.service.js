"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var AiKnowledgeService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AiKnowledgeService = void 0;
const common_1 = require("@nestjs/common");
const supabase_js_1 = require("@supabase/supabase-js");
const supabase_provider_1 = require("../../config/supabase.provider");
const ai_knowledge_chunk_util_1 = require("./ai-knowledge-chunk.util");
const ai_knowledge_embeddings_util_1 = require("./ai-knowledge-embeddings.util");
let AiKnowledgeService = class AiKnowledgeService {
    static { AiKnowledgeService_1 = this; }
    sb;
    logger = new common_1.Logger(AiKnowledgeService_1.name);
    constructor(sb) {
        this.sb = sb;
    }
    get openaiKey() {
        return process.env.OPENAI_API_KEY;
    }
    async list(tenantId) {
        const { data, error } = await this.sb.from('ai_knowledge_documents').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false });
        if (error)
            throw new common_1.BadRequestException(error.message);
        return data ?? [];
    }
    async get(tenantId, id) {
        const { data, error } = await this.sb.from('ai_knowledge_documents').select('*').eq('id', id).eq('tenant_id', tenantId).single();
        if (error || !data)
            throw new common_1.NotFoundException(`document #${id} not found`);
        return data;
    }
    async create(tenantId, title, content) {
        const { data, error } = await this.sb.from('ai_knowledge_documents').insert({ tenant_id: tenantId, title, content }).select().single();
        if (error)
            throw new common_1.BadRequestException(error.message);
        const warning = await this.ingestDocument(tenantId, data.id, content);
        return { ...data, warning };
    }
    async update(tenantId, id, patch) {
        const { data, error } = await this.sb.from('ai_knowledge_documents')
            .update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id).eq('tenant_id', tenantId).select().single();
        if (error)
            throw new common_1.BadRequestException(error.message);
        if (!data)
            throw new common_1.NotFoundException(`document #${id} not found`);
        let warning;
        if (patch.content)
            warning = await this.ingestDocument(tenantId, id, patch.content);
        return { ...data, warning };
    }
    async remove(tenantId, id) {
        const { error } = await this.sb.from('ai_knowledge_documents').delete().eq('id', id).eq('tenant_id', tenantId);
        if (error)
            throw new common_1.BadRequestException(error.message);
    }
    static AGENT_SETTINGS_COLS = 'ai_agent_custom_prompt, ai_agent_use_name, ai_agent_use_billing_status, ai_agent_use_knowledge_base, ai_agent_max_replies, ai_agent_objectives, ai_agent_business_type, ai_agent_setup_completed, ai_agent_capture_fields, agent_followup_enabled, agent_followup_steps';
    async getAgentSettings(tenantId) {
        const { data, error } = await this.sb.from('tenants')
            .select(AiKnowledgeService_1.AGENT_SETTINGS_COLS)
            .eq('id', tenantId).single();
        if (error)
            throw new common_1.BadRequestException(error.message);
        return data;
    }
    async updateAgentSettings(tenantId, patch) {
        const { data, error } = await this.sb.from('tenants')
            .update(patch).eq('id', tenantId)
            .select(AiKnowledgeService_1.AGENT_SETTINGS_COLS)
            .single();
        if (error)
            throw new common_1.BadRequestException(error.message);
        return data;
    }
    async reindexAll(tenantId) {
        const docs = await this.list(tenantId);
        const warnings = [];
        for (const doc of docs) {
            const warning = await this.ingestDocument(tenantId, doc.id, doc.content);
            if (warning)
                warnings.push(`${doc.title}: ${warning}`);
        }
        return { reindexed: docs.length, warnings };
    }
    async ingestDocument(tenantId, documentId, content) {
        const chunks = (0, ai_knowledge_chunk_util_1.chunkText)(content);
        await this.sb.from('ai_knowledge_chunks').delete().eq('document_id', documentId);
        if (chunks.length === 0)
            return undefined;
        let embeddings = null;
        let embedError;
        if (this.openaiKey) {
            try {
                embeddings = await (0, ai_knowledge_embeddings_util_1.embedTexts)(this.openaiKey, chunks);
            }
            catch (err) {
                embedError = err.message;
                this.logger.error(`embed failed: ${err.message}`);
            }
        }
        const rows = chunks.map((c, i) => ({
            document_id: documentId, tenant_id: tenantId, chunk_index: i, content: c,
            embedding: embeddings ? (0, ai_knowledge_embeddings_util_1.toVectorLiteral)(embeddings[i]) : null,
        }));
        const { error } = await this.sb.from('ai_knowledge_chunks').insert(rows);
        if (error)
            throw new common_1.BadRequestException(error.message);
        return embedError ? `Indexado semántico falló (${embedError}) — la búsqueda léxica sigue funcionando.` : undefined;
    }
    async retrieveKnowledge(tenantId, queryText, k = 5) {
        const query = queryText.trim();
        if (!query || k <= 0)
            return [];
        try {
            const { count, error } = await this.sb.from('ai_knowledge_chunks').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId);
            if (error || !count)
                return [];
        }
        catch {
            return [];
        }
        const picked = new Map();
        if (this.openaiKey) {
            try {
                const [queryEmbedding] = await (0, ai_knowledge_embeddings_util_1.embedTexts)(this.openaiKey, [query]);
                if (queryEmbedding) {
                    const { data, error } = await this.sb.rpc('match_ai_knowledge_semantic', {
                        p_tenant_id: tenantId, p_query_embedding: (0, ai_knowledge_embeddings_util_1.toVectorLiteral)(queryEmbedding), p_match_count: k,
                    });
                    if (!error && Array.isArray(data))
                        for (const row of data)
                            picked.set(row.id, row.content);
                }
            }
            catch (err) {
                this.logger.error(`semantic retrieval failed, falling back to FTS: ${err.message}`);
            }
        }
        if (picked.size < k) {
            try {
                const { data, error } = await this.sb.rpc('match_ai_knowledge_fts', { p_tenant_id: tenantId, p_query: query, p_match_count: k });
                if (!error && Array.isArray(data)) {
                    for (const row of data) {
                        if (picked.size >= k)
                            break;
                        if (!picked.has(row.id))
                            picked.set(row.id, row.content);
                    }
                }
            }
            catch (err) {
                this.logger.error(`lexical retrieval failed: ${err.message}`);
            }
        }
        return Array.from(picked.values()).slice(0, k);
    }
};
exports.AiKnowledgeService = AiKnowledgeService;
exports.AiKnowledgeService = AiKnowledgeService = AiKnowledgeService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [supabase_js_1.SupabaseClient])
], AiKnowledgeService);
//# sourceMappingURL=ai-knowledge.service.js.map
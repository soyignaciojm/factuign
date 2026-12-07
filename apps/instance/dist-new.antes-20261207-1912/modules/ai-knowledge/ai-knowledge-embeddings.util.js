"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.EMBEDDING_MODEL = void 0;
exports.toVectorLiteral = toVectorLiteral;
exports.embedTexts = embedTexts;
const axios_1 = __importDefault(require("axios"));
const OPENAI_EMBEDDINGS_URL = 'https://api.openai.com/v1/embeddings';
exports.EMBEDDING_MODEL = 'text-embedding-3-small';
const BATCH_SIZE = 96;
function toVectorLiteral(embedding) {
    return `[${embedding.join(',')}]`;
}
async function embedTexts(apiKey, inputs) {
    if (inputs.length === 0)
        return [];
    const out = [];
    for (let start = 0; start < inputs.length; start += BATCH_SIZE) {
        const batch = inputs.slice(start, start + BATCH_SIZE);
        const res = await axios_1.default.post(OPENAI_EMBEDDINGS_URL, { model: exports.EMBEDDING_MODEL, input: batch }, {
            headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
            timeout: 30_000,
        });
        const rows = res.data?.data ?? [];
        if (rows.length !== batch.length)
            throw new Error('Embeddings response was malformed.');
        const ordered = [...rows].sort((a, b) => a.index - b.index);
        for (const r of ordered)
            out.push(r.embedding);
    }
    return out;
}
//# sourceMappingURL=ai-knowledge-embeddings.util.js.map
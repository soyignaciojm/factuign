import axios from 'axios';

const OPENAI_EMBEDDINGS_URL = 'https://api.openai.com/v1/embeddings';
export const EMBEDDING_MODEL = 'text-embedding-3-small';
const BATCH_SIZE = 96;

/** Formatea un vector para el cast pgvector: `[0.1,0.2,...]`. */
export function toVectorLiteral(embedding: number[]): string {
  return `[${embedding.join(',')}]`;
}

/** Puerto de wacrm src/lib/ai/embeddings.ts — embebe en lotes, preserva el orden de entrada. */
export async function embedTexts(apiKey: string, inputs: string[]): Promise<number[][]> {
  if (inputs.length === 0) return [];
  const out: number[][] = [];

  for (let start = 0; start < inputs.length; start += BATCH_SIZE) {
    const batch = inputs.slice(start, start + BATCH_SIZE);
    const res = await axios.post(OPENAI_EMBEDDINGS_URL, { model: EMBEDDING_MODEL, input: batch }, {
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      timeout: 30_000,
    });
    const rows: { embedding: number[]; index: number }[] = res.data?.data ?? [];
    if (rows.length !== batch.length) throw new Error('Embeddings response was malformed.');
    const ordered = [...rows].sort((a, b) => a.index - b.index);
    for (const r of ordered) out.push(r.embedding);
  }
  return out;
}

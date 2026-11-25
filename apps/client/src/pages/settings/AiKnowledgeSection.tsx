import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Plus, Trash2, Loader2, RefreshCw, X, FileText } from 'lucide-react';

interface Doc { id: string; title: string; content: string; created_at: string; }

function DocModal({ doc, onClose }: { doc?: Doc; onClose: () => void }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState(doc?.title ?? '');
  const [content, setContent] = useState(doc?.content ?? '');

  const save = useMutation({
    mutationFn: () => doc
      ? api.patch(`/ai-knowledge/documents/${doc.id}`, { title, content })
      : api.post('/ai-knowledge/documents', { title, content }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['ai-knowledge-docs'] }); onClose(); },
  });

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[85vh] flex flex-col">
        <div className="flex justify-between items-center px-5 py-4 border-b border-gray-100 shrink-0">
          <h3 className="font-bold text-gray-900">{doc ? 'Editar documento' : 'Nuevo documento'}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={18}/></button>
        </div>
        <div className="p-5 overflow-y-auto space-y-3">
          <input className="input w-full" placeholder="Título (ej: Política de devoluciones)" value={title} onChange={e => setTitle(e.target.value)}/>
          <textarea className="input w-full text-sm" rows={10} placeholder="Pega aquí el contenido — FAQs, políticas, información de producto…" value={content} onChange={e => setContent(e.target.value)}/>
          {save.isError && <p className="text-xs text-red-500">Error al guardar el documento.</p>}
        </div>
        <div className="flex justify-end gap-2 px-5 py-4 border-t border-gray-100 shrink-0">
          <button onClick={onClose} className="btn-ghost">Cancelar</button>
          <button onClick={() => title && content && save.mutate()} disabled={!title || !content || save.isPending} className="btn-primary disabled:opacity-40">
            {save.isPending ? <Loader2 size={13} className="animate-spin"/> : 'Guardar'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function AiKnowledgeSection() {
  const qc = useQueryClient();
  const [modalDoc, setModalDoc] = useState<Doc | null | undefined>(undefined);

  const { data: docs = [], isLoading } = useQuery<Doc[]>({
    queryKey: ['ai-knowledge-docs'],
    queryFn: () => api.get('/ai-knowledge/documents').then(r => r.data),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/ai-knowledge/documents/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['ai-knowledge-docs'] }),
  });

  const reindex = useMutation({
    mutationFn: () => api.post('/ai-knowledge/reindex').then(r => r.data),
  });

  return (
    <div className="card p-6 space-y-4">
      <div className="border-b border-gray-100 pb-4 flex items-center justify-between">
        <div>
          <h3 className="font-semibold text-gray-900">Base de conocimiento del agente IA</h3>
          <p className="text-sm text-gray-500 mt-0.5">Documentos que el agente usa para responder mejor (FAQs, políticas, info de producto)</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => reindex.mutate()} disabled={reindex.isPending} className="btn-ghost text-sm">
            {reindex.isPending ? <Loader2 size={13} className="animate-spin"/> : <RefreshCw size={13}/>} Reindexar todo
          </button>
          <button onClick={() => setModalDoc(null)} className="btn-primary text-sm"><Plus size={13}/> Nuevo</button>
        </div>
      </div>

      {reindex.data && (
        <p className="text-xs text-gray-500">
          Reindexados {reindex.data.reindexed} documentos.
          {reindex.data.warnings?.length > 0 && ` Avisos: ${reindex.data.warnings.join('; ')}`}
        </p>
      )}

      {isLoading && <Loader2 className="animate-spin text-gray-300" size={20}/>}
      {!isLoading && docs.length === 0 && (
        <div className="text-center py-10 text-gray-400">
          <FileText size={28} className="mx-auto mb-2 opacity-30"/>
          <p className="text-sm">Sin documentos aún. Sin base de conocimiento el agente responde sin contexto adicional.</p>
        </div>
      )}
      <div className="space-y-2">
        {docs.map(doc => (
          <div key={doc.id} className="flex items-center gap-3 p-3 rounded-xl border border-gray-100 bg-gray-50">
            <div className="flex-1 min-w-0 cursor-pointer" onClick={() => setModalDoc(doc)}>
              <div className="font-medium text-sm text-gray-900">{doc.title}</div>
              <div className="text-xs text-gray-400 truncate">{doc.content.slice(0, 100)}</div>
            </div>
            <button onClick={() => confirm(`¿Eliminar "${doc.title}"?`) && remove.mutate(doc.id)} className="p-1.5 text-gray-400 hover:text-red-500">
              <Trash2 size={14}/>
            </button>
          </div>
        ))}
      </div>

      {modalDoc !== undefined && <DocModal doc={modalDoc ?? undefined} onClose={() => setModalDoc(undefined)}/>}
    </div>
  );
}

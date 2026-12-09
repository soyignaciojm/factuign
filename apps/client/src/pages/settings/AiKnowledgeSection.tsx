import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ask } from '@/lib/confirm';
import { Plus, Trash2, Loader2, RefreshCw, FileText, ArrowLeft, Save, Type, Pencil } from 'lucide-react';

interface Doc { id: string; title: string; content: string; created_at: string; }

/** Editor a toda la anchura, dentro de la propia página (una ventana flotante aquí se cortaba y era pequeña). */
function DocEditor({ doc, onClose }: { doc?: Doc; onClose: () => void }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState(doc?.title ?? '');
  const [content, setContent] = useState(doc?.content ?? '');
  const [big, setBig] = useState(false);
  const dirty = title !== (doc?.title ?? '') || content !== (doc?.content ?? '');
  const words = content.trim() ? content.trim().split(/\s+/).length : 0;

  const save = useMutation({
    mutationFn: () => doc
      ? api.patch(`/ai-knowledge/documents/${doc.id}`, { title, content })
      : api.post('/ai-knowledge/documents', { title, content }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['ai-knowledge-docs'] }); onClose(); },
  });
  const close = async () => {
    if (!dirty || await ask('Hay cambios sin guardar. Si sales ahora se pierden.', 'Salir sin guardar', true)) onClose();
  };
  const canSave = !!title.trim() && !!content.trim() && dirty && !save.isPending;

  return (
    <div className="card p-6 space-y-4">
      <div className="flex items-center gap-3 flex-wrap">
        <button type="button" onClick={close} className="btn-ghost text-sm"><ArrowLeft size={14}/> Volver a la lista</button>
        <h3 className="font-semibold text-gray-900 flex-1">{doc ? 'Editar documento' : 'Nuevo documento'}</h3>
        <button type="button" onClick={() => setBig(b => !b)} className="btn-ghost text-sm" title="Cambiar el tamaño de la letra">
          <Type size={14}/> {big ? 'Letra normal' : 'Letra grande'}
        </button>
        <button type="button" onClick={() => canSave && save.mutate()} disabled={!canSave} className="btn-primary text-sm disabled:opacity-40">
          {save.isPending ? <Loader2 size={13} className="animate-spin"/> : <Save size={13}/>} Guardar
        </button>
      </div>

      <div>
        <label className="label">Título</label>
        <input className="input w-full" placeholder="Por ejemplo: Servicios y precios" value={title} onChange={e => setTitle(e.target.value)}/>
      </div>

      <div>
        <label className="label">Contenido</label>
        <textarea
          className={`input w-full leading-relaxed resize-y ${big ? 'text-lg' : 'text-base'}`}
          style={{ minHeight: '62vh' }}
          placeholder="Escribe o pega aquí el contenido: productos, servicios, precios, preguntas frecuentes, condiciones…"
          value={content} onChange={e => setContent(e.target.value)}/>
        <div className="flex items-center justify-between gap-3 mt-1.5 flex-wrap">
          <p className="text-xs text-gray-400">Puedes agrandar el cuadro arrastrando su esquina inferior derecha.</p>
          <p className="text-xs text-gray-400">{words.toLocaleString('es-ES')} palabras · {content.length.toLocaleString('es-ES')} caracteres</p>
        </div>
      </div>

      {save.isError && <p className="text-sm text-red-600">No se ha podido guardar el documento. Inténtalo de nuevo.</p>}

      <div className="flex justify-end gap-2 border-t border-gray-100 pt-4">
        <button type="button" onClick={close} className="btn-ghost">{dirty ? 'Cancelar' : 'Cerrar'}</button>
        <button type="button" onClick={() => canSave && save.mutate()} disabled={!canSave} className="btn-primary disabled:opacity-40">
          {save.isPending ? <Loader2 size={13} className="animate-spin"/> : <Save size={13}/>} Guardar
        </button>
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

  if (modalDoc !== undefined) return <DocEditor key={modalDoc?.id ?? 'nuevo'} doc={modalDoc ?? undefined} onClose={() => setModalDoc(undefined)}/>;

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
          <div key={doc.id} className="flex items-start gap-3 p-4 rounded-xl border border-gray-100 bg-gray-50 hover:border-gray-200 transition-colors">
            <div className="flex-1 min-w-0 cursor-pointer" onClick={() => setModalDoc(doc)}>
              <div className="font-medium text-gray-900">{doc.title}</div>
              <div className="text-sm text-gray-500 mt-1 line-clamp-3 whitespace-pre-line">{doc.content.slice(0, 400)}</div>
              <div className="text-xs text-gray-400 mt-1.5">{doc.content.length.toLocaleString('es-ES')} caracteres</div>
            </div>
            <button onClick={() => setModalDoc(doc)} className="btn-ghost text-sm shrink-0"><Pencil size={13}/> Abrir</button>
            <button title="Eliminar" onClick={async () => { if (await ask(`Se eliminará «${doc.title}» y el agente dejará de usarlo.`, 'Eliminar', true)) remove.mutate(doc.id); }} className="p-2 text-gray-400 hover:text-red-500 shrink-0">
              <Trash2 size={15}/>
            </button>
          </div>
        ))}
      </div>

    </div>
  );
}

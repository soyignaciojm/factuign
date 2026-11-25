import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Plus, Trash2, Loader2, X, Copy, Check, Key } from 'lucide-react';

interface ApiKey {
  id: string; name: string; key_prefix: string; scopes: string[];
  last_used_at: string | null; expires_at: string | null; revoked_at: string | null; created_at: string;
}

const SCOPES = ['contacts:read', 'contacts:write', 'conversations:read', 'messages:read', 'messages:send'];

function NewKeyModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);

  const create = useMutation({
    mutationFn: () => api.post('/admin/api-keys', { name, scopes }).then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['api-keys'] }),
  });

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6">
        {!create.data ? (
          <>
            <div className="flex justify-between items-center mb-4">
              <h3 className="font-bold text-gray-900">Nueva API key</h3>
              <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={18}/></button>
            </div>
            <input className="input w-full mb-3" placeholder="Nombre (ej: Integración n8n)" value={name} onChange={e => setName(e.target.value)}/>
            <p className="label mb-1">Permisos</p>
            <div className="flex flex-wrap gap-1.5 mb-4">
              {SCOPES.map(s => (
                <button key={s} onClick={() => setScopes(prev => prev.includes(s) ? prev.filter(x => x !== s) : [...prev, s])}
                  className={`text-xs px-2 py-1 rounded-full border ${scopes.includes(s) ? 'border-[var(--primary)] bg-[var(--primary-light)] text-[var(--primary)]' : 'border-gray-200 text-gray-600'}`}>
                  {s}
                </button>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={onClose} className="btn-ghost">Cancelar</button>
              <button onClick={() => name && scopes.length && create.mutate()} disabled={!name || !scopes.length || create.isPending} className="btn-primary disabled:opacity-40">
                {create.isPending ? <Loader2 size={13} className="animate-spin"/> : 'Crear'}
              </button>
            </div>
          </>
        ) : (
          <>
            <h3 className="font-bold text-gray-900 mb-2">Guarda esta key ahora</h3>
            <p className="text-xs text-gray-500 mb-3">No podrás volver a verla completa después de cerrar este diálogo.</p>
            <div className="flex items-center gap-2 p-3 rounded-xl bg-gray-50 border border-gray-100 mb-4">
              <code className="text-xs flex-1 break-all">{create.data.plaintext}</code>
              <button onClick={() => { navigator.clipboard.writeText(create.data.plaintext); setCopied(true); }} className="p-1.5 text-gray-400 hover:text-gray-600">
                {copied ? <Check size={14} className="text-green-500"/> : <Copy size={14}/>}
              </button>
            </div>
            <button onClick={onClose} className="btn-primary w-full">Entendido</button>
          </>
        )}
      </div>
    </div>
  );
}

export default function ApiKeysSection() {
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);

  const { data: keys = [], isLoading } = useQuery<ApiKey[]>({ queryKey: ['api-keys'], queryFn: () => api.get('/admin/api-keys').then(r => r.data) });

  const revoke = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/api-keys/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['api-keys'] }),
  });

  return (
    <div className="card p-6 space-y-4">
      <div className="border-b border-gray-100 pb-4 flex items-center justify-between">
        <div>
          <h3 className="font-semibold text-gray-900">API pública</h3>
          <p className="text-sm text-gray-500 mt-0.5">Claves para integrar factuIGN con herramientas externas (n8n, scripts, etc.) vía <code className="bg-gray-100 px-1 rounded">/api/v1</code></p>
        </div>
        <button onClick={() => setCreating(true)} className="btn-primary text-sm"><Plus size={13}/> Nueva key</button>
      </div>

      {isLoading && <Loader2 className="animate-spin text-gray-300" size={20}/>}
      {!isLoading && keys.length === 0 && (
        <div className="text-center py-10 text-gray-400">
          <Key size={28} className="mx-auto mb-2 opacity-30"/>
          <p className="text-sm">Sin API keys aún.</p>
        </div>
      )}
      <div className="space-y-2">
        {keys.map(k => (
          <div key={k.id} className="flex items-center gap-3 p-3 rounded-xl border border-gray-100 bg-gray-50">
            <div className="flex-1 min-w-0">
              <div className="font-medium text-sm text-gray-900">{k.name} {k.revoked_at && <span className="text-xs text-red-500">(revocada)</span>}</div>
              <div className="text-xs text-gray-400 font-mono">{k.key_prefix}…</div>
              <div className="flex flex-wrap gap-1 mt-1">
                {k.scopes.map(s => <span key={s} className="text-[10px] px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-500">{s}</span>)}
              </div>
            </div>
            {!k.revoked_at && (
              <button onClick={() => confirm(`¿Revocar "${k.name}"?`) && revoke.mutate(k.id)} className="p-1.5 text-gray-400 hover:text-red-500">
                <Trash2 size={14}/>
              </button>
            )}
          </div>
        ))}
      </div>

      {creating && <NewKeyModal onClose={() => setCreating(false)}/>}
    </div>
  );
}

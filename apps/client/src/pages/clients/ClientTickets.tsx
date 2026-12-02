import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { LifeBuoy, Loader2, Plus, Send, CheckCircle, RotateCcw, ChevronDown, ChevronUp, ExternalLink } from 'lucide-react';

interface Message { id: string; from: 'client' | 'team'; author: string; text: string; at: string; }
interface Ticket { id: string; number: number; subject: string; status: 'open' | 'answered' | 'closed'; messages: Message[]; updated_at: string; project?: { id: string; name: string } | null; }

export const TICKET_STATUS: Record<Ticket['status'], { label: string; cls: string }> = {
  open: { label: 'Espera tu respuesta', cls: 'bg-amber-100 text-amber-700' },
  answered: { label: 'Respondido', cls: 'bg-emerald-100 text-emerald-700' },
  closed: { label: 'Cerrado', cls: 'bg-gray-100 text-gray-500' },
};
const when = (iso: string) => new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const errorText = (e: any) => { const m = e?.response?.data?.message; return Array.isArray(m) ? m.join(' ') : (m ?? 'No se ha podido guardar.'); };

/** Tickets de soporte del cliente: los que abre desde su portal y los que le abres tú. */
export function ClientTickets({ clientId }: { clientId: string }) {
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const { data, isLoading } = useQuery<{ ready: boolean; tickets: Ticket[] }>({ queryKey: ['tickets', clientId], queryFn: () => api.get('/tickets', { params: { client_id: clientId } }).then(r => r.data), refetchInterval: 60000 });
  const [open, setOpen] = useState<string | null>(params.get('ticket'));
  const [reply, setReply] = useState('');
  const [creating, setCreating] = useState(false);
  const [subject, setSubject] = useState(''); const [message, setMessage] = useState('');
  useEffect(() => { setReply(''); }, [open]);
  useEffect(() => { if (params.get('ticket') && data?.tickets?.length) document.getElementById('client-tickets')?.scrollIntoView({ block: 'start' }); }, [data?.tickets?.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const refresh = () => { qc.invalidateQueries({ queryKey: ['tickets', clientId] }); qc.invalidateQueries({ queryKey: ['tickets-pending'] }); };
  const send = useMutation({ mutationFn: (v: { id: string; close: boolean }) => api.post(`/tickets/${v.id}/reply`, { message: reply, close: v.close }), onSuccess: () => { setReply(''); refresh(); } });
  const status = useMutation({ mutationFn: (v: { id: string; status: string }) => api.put(`/tickets/${v.id}`, { status: v.status }), onSuccess: refresh });
  const create = useMutation({ mutationFn: () => api.post('/tickets', { client_id: clientId, subject, message }), onSuccess: r => { setCreating(false); setSubject(''); setMessage(''); setOpen(r.data.id); refresh(); } });
  const tickets = data?.tickets ?? [];
  const waiting = tickets.filter(t => t.status === 'open').length;

  return (
    <div className="card p-5" id="client-tickets">
      <div className="flex items-center gap-2 mb-3">
        <LifeBuoy size={14} className="text-sky-500"/>
        <h3 className="font-semibold text-gray-900 text-sm">Tickets</h3>
        <span className="text-xs text-gray-400">{tickets.length}</span>
        {waiting > 0 && <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">{waiting} {waiting === 1 ? 'espera' : 'esperan'} tu respuesta</span>}
        <a href={`/portal/c/${clientId}`} target="_blank" rel="noopener noreferrer" className="btn-ghost text-xs ml-auto"><ExternalLink size={13}/> Ver su portal</a>
        {data?.ready && !creating && <button type="button" className="btn-ghost text-xs" onClick={() => setCreating(true)}><Plus size={13}/> Abrir ticket</button>}
      </div>

      {data?.ready === false && <p className="text-sm text-amber-700">Falta crear la tabla de tickets en la base de datos (migración 033).</p>}
      {isLoading && <Loader2 size={16} className="animate-spin text-gray-300"/>}

      {creating && (
        <div className="space-y-2 mb-4 rounded-xl border border-gray-100 p-3">
          <label className="label" htmlFor="ct-subject">Asunto</label>
          <input id="ct-subject" className="input text-sm" maxLength={200} value={subject} onChange={e => setSubject(e.target.value)}/>
          <label className="label" htmlFor="ct-message">Mensaje para el cliente</label>
          <textarea id="ct-message" className="input text-sm resize-y" rows={3} maxLength={4000} value={message} onChange={e => setMessage(e.target.value)}/>
          <p className="text-xs text-gray-400">El cliente lo verá en su portal y recibirá un correo.</p>
          {create.isError && <p className="text-sm text-red-600">{errorText(create.error)}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost text-sm" onClick={() => setCreating(false)}>Cancelar</button>
            <button type="button" className="btn-primary text-sm disabled:opacity-40" disabled={!subject.trim() || !message.trim() || create.isPending} onClick={() => create.mutate()}>{create.isPending ? <Loader2 size={14} className="animate-spin"/> : <Send size={14}/>} Enviar</button>
          </div>
        </div>
      )}

      {data?.ready && tickets.length === 0 && !creating && <p className="text-sm text-gray-400">Este cliente no tiene tickets.</p>}

      <div className="space-y-2">
        {tickets.map(t => {
          const st = TICKET_STATUS[t.status]; const isOpen = open === t.id;
          return (
            <div key={t.id} className="rounded-xl border border-gray-100 overflow-hidden">
              <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : t.id)} className="w-full text-left px-3 py-2.5 flex items-center gap-3 hover:bg-gray-50">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-gray-900 truncate"><span className="font-mono text-gray-400 mr-2">#{t.number}</span>{t.subject}</span>
                  <span className="block text-xs text-gray-400">{when(t.updated_at)}{t.project?.name ? ` · ${t.project.name}` : ''}</span>
                </span>
                <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${st.cls}`}>{st.label}</span>
                {isOpen ? <ChevronUp size={15} className="text-gray-400 shrink-0"/> : <ChevronDown size={15} className="text-gray-400 shrink-0"/>}
              </button>
              {isOpen && (
                <div className="px-3 pb-3 pt-2 border-t border-gray-50 space-y-2">
                  {t.messages.map(m => (
                    <div key={m.id} className={`flex ${m.from === 'team' ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap break-words ${m.from === 'team' ? 'text-white' : 'bg-gray-100 text-gray-800'}`} style={m.from === 'team' ? { background: 'var(--primary)' } : undefined}>
                        <p className={`text-[11px] font-semibold mb-0.5 ${m.from === 'team' ? 'text-white/80' : 'text-gray-500'}`}>{m.from === 'team' ? 'Tú' : (m.author || 'Cliente')} · {when(m.at)}</p>
                        {m.text}
                      </div>
                    </div>
                  ))}
                  <label className="sr-only" htmlFor={`ct-reply-${t.id}`}>Respuesta</label>
                  <textarea id={`ct-reply-${t.id}`} className="input text-sm resize-y" rows={3} maxLength={4000} value={reply} onChange={e => setReply(e.target.value)} placeholder="Escribe la respuesta. Al cliente le llega un correo con el enlace a su portal."/>
                  {(send.isError || status.isError) && <p className="text-sm text-red-600">{errorText(send.error ?? status.error)}</p>}
                  <div className="flex flex-wrap justify-end gap-2">
                    {t.status === 'closed'
                      ? <button type="button" className="btn-ghost text-xs" disabled={status.isPending} onClick={() => status.mutate({ id: t.id, status: 'open' })}><RotateCcw size={13}/> Reabrir</button>
                      : <button type="button" className="btn-ghost text-xs" disabled={status.isPending} onClick={() => status.mutate({ id: t.id, status: 'closed' })}><CheckCircle size={13}/> Cerrar sin responder</button>}
                    <button type="button" className="btn-outline text-sm disabled:opacity-40" disabled={!reply.trim() || send.isPending} onClick={() => send.mutate({ id: t.id, close: true })}>Responder y cerrar</button>
                    <button type="button" className="btn-primary text-sm disabled:opacity-40" disabled={!reply.trim() || send.isPending} onClick={() => send.mutate({ id: t.id, close: false })}>{send.isPending ? <Loader2 size={14} className="animate-spin"/> : <Send size={14}/>} Responder</button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

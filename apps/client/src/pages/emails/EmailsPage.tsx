import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Mail, RefreshCw, Paperclip, Loader2, UserRound, Search, ArrowLeft, Sparkles, Send, Trash2 } from 'lucide-react';

import { ask } from '@/lib/confirm';
interface Addr { name: string; address: string; }
interface Msg { uid: number; subject: string; date: string; from: Addr[]; to: Addr[]; unread: boolean; has_attachments: boolean; client: { id: string; name: string } | null; draft?: 'ready' | 'sent' | null; }
interface Draft { text: string; subject: string; to: string; at: string; sent_at?: string; }
type Folder = 'inbox' | 'sent';

const who = (l: Addr[]) => l.map(a => a.name || a.address).join(', ') || '(desconocido)';
const day = (iso: string) => {
  const d = new Date(iso), now = new Date();
  const same = d.toDateString() === now.toDateString();
  return same ? d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
};
const errorText = (e: any) => { const m = e?.response?.data?.message; return Array.isArray(m) ? m.join(' ') : (m ?? 'No se ha podido leer el buzón.'); };

/** Respuesta a un correo recibido: borrador preparado con lo que se sabe del cliente; se revisa y se envía a mano. */
function ReplyBox({ msg, initial, draftKey, replyTo }: { msg: Msg; initial: Draft | null; draftKey: string; replyTo?: string | null }) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Draft | null>(initial);
  const [text, setText] = useState(initial?.text ?? '');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const build = useMutation({
    mutationFn: (force: boolean) => api.post('/email-inbox/draft', { uid: msg.uid, force }).then(r => r.data),
    onSuccess: (r: any) => {
      if (r.draft) { setDraft(r.draft); setText(r.draft.text); setNote(null); qc.invalidateQueries({ queryKey: ['email-mailbox'] }); }
      else setNote({ ok: false, text: r.skipped ?? 'No se ha podido preparar el borrador.' });
    },
    onError: (e: any) => setNote({ ok: false, text: errorText(e) }),
  });
  const save = useMutation({ mutationFn: () => api.put('/email-inbox/draft', { key: draftKey, text }), onSuccess: () => setNote({ ok: true, text: 'Borrador guardado.' }) });
  const send = useMutation({
    mutationFn: () => api.post('/email-inbox/reply', { uid: msg.uid, text }).then(r => r.data),
    onSuccess: (r: any) => { setDraft(d => (d ? { ...d, text, sent_at: new Date().toISOString() } : d)); setNote({ ok: true, text: `Enviado a ${r.to}${r.archived ? ' y guardado en Enviados.' : '.'}` }); qc.invalidateQueries({ queryKey: ['email-mailbox'] }); },
    onError: (e: any) => setNote({ ok: false, text: errorText(e) }),
  });
  const gaps = (text.match(/\[[^\]\n]{2,60}\]/g) ?? []);
  const busy = build.isPending || send.isPending || save.isPending;

  return (
    <div className="border-t border-gray-100 p-5 bg-gray-50">
      <div className="flex items-center justify-between gap-3 flex-wrap mb-2">
        <h3 className="text-sm font-semibold text-gray-900">
          {draft?.sent_at ? 'Respuesta enviada' : draft ? 'Borrador de respuesta' : 'Responder'}
          {draft?.sent_at && <span className="ml-2 text-xs font-normal text-gray-400">{new Date(draft.sent_at).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' })}</span>}
        </h3>
        <button type="button" disabled={busy} className="btn-ghost text-xs py-1.5 px-3"
          onClick={async () => { if (!draft || await ask('Se va a escribir un borrador nuevo y se perderá el texto actual. ¿Seguir?', 'Seguir')) build.mutate(!!draft); }}>
          {build.isPending ? <Loader2 size={13} className="animate-spin"/> : <Sparkles size={13}/>} {draft ? 'Volver a preparar' : 'Preparar borrador'}
        </button>
      </div>
      {!draft && !build.isPending && (
        <p className="text-xs text-gray-500 mb-2">
          {msg.client ? `Se prepara con lo que el programa sabe de ${msg.client.name}: su estado, proyectos, matrícula, pendientes y los últimos correos.` : 'Este remitente no es un cliente: el borrador se prepara solo con lo que dice el correo. También puedes escribir tú la respuesta.'}
        </p>
      )}
      <label className="sr-only" htmlFor="reply-text">Texto de la respuesta</label>
      <textarea id="reply-text" className="input text-sm leading-relaxed" rows={draft ? 12 : 4} value={text} onChange={e => setText(e.target.value)}
        placeholder="Escribe aquí tu respuesta, o pulsa «Preparar borrador»."/>
      {gaps.length > 0 && (
        <p className="text-xs text-amber-700 mt-1">Hay {gaps.length === 1 ? 'un dato' : `${gaps.length} datos`} por completar entre corchetes: {gaps.slice(0, 4).join(' ')}. Complétalos o bórralos antes de enviar.</p>
      )}
      <div className="flex items-center gap-2 mt-3 flex-wrap">
        <button type="button" className="btn-primary text-sm" disabled={busy || !text.trim() || gaps.length > 0}
          onClick={async () => { if (await ask(`Se va a enviar este correo a ${replyTo || msg.from[0]?.address || 'el remitente'}. ¿Enviar?`, 'Enviar')) send.mutate(); }}>
          {send.isPending ? <Loader2 size={14} className="animate-spin"/> : <Send size={14}/>} Enviar respuesta
        </button>
        {draft && <button type="button" className="btn-ghost text-sm" disabled={busy} onClick={() => save.mutate()}>Guardar borrador</button>}
        <span className="text-xs text-gray-400">Sale desde tu buzón, con tu firma.</span>
      </div>
      {note && <p className={`text-xs mt-2 ${note.ok ? 'text-emerald-700' : 'text-red-600'}`} role="status">{note.text}</p>}
    </div>
  );
}

function Reader({ folder, msg, onBack }: { folder: Folder; msg: Msg; onBack: () => void }) {
  const qc = useQueryClient();
  const remove = useMutation({
    mutationFn: () => api.delete('/email-inbox/message', { params: { folder, uid: msg.uid } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['email-mailbox'] }); onBack(); },
    onError: (e: any) => { void ask(`No se ha podido borrar: ${e?.response?.data?.message ?? e?.message ?? 'error desconocido'}`, 'Entendido'); },
  });
  const { data, isLoading, isError, error } = useQuery<{ key: string; draft: Draft | null; reply_to?: string | null; text: string; attachments: { name: string; size: number }[] }>({
    queryKey: ['email-message', folder, msg.uid],
    queryFn: () => api.get('/email-inbox/message', { params: { folder, uid: msg.uid } }).then(r => r.data),
    staleTime: 5 * 60_000,
  });
  return (
    <div className="flex-1 min-w-0 flex flex-col">
      <div className="p-5 border-b border-gray-100">
        <button type="button" onClick={onBack} className="btn-ghost text-xs py-1 px-2 mb-2 lg:hidden"><ArrowLeft size={13}/> Volver</button>
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-lg font-bold text-gray-900 break-words min-w-0">{msg.subject}</h2>
          <button type="button" disabled={remove.isPending} className="btn-ghost text-xs py-1.5 px-3 text-red-600 shrink-0"
            onClick={async () => { if (await ask(`¿Borrar este correo? Se mueve a la papelera de tu buzón.${msg.client ? ' La copia guardada en la ficha del cliente se conserva.' : ''}`, 'Borrar', true)) remove.mutate(); }}>
            {remove.isPending ? <Loader2 size={13} className="animate-spin"/> : <Trash2 size={13}/>} Borrar
          </button>
        </div>
        {remove.isError && <p className="text-xs text-red-600 mt-1" role="alert">{errorText(remove.error)}</p>}
        <p className="text-sm text-gray-600 mt-1 break-words">
          <span className="text-gray-400">De:</span> {msg.from.map(a => a.name ? `${a.name} <${a.address}>` : a.address).join(', ')}
        </p>
        <p className="text-sm text-gray-600 break-words"><span className="text-gray-400">Para:</span> {msg.to.map(a => a.address).join(', ')}</p>
        <div className="flex items-center gap-2 mt-2 flex-wrap">
          <span className="text-xs text-gray-400">{new Date(msg.date).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
          {msg.client && (
            <Link to={`/clients/${msg.client.id}`} className="text-xs font-medium px-2 py-0.5 rounded-full bg-violet-100 text-violet-700 inline-flex items-center gap-1 hover:underline">
              <UserRound size={11}/> Cliente: {msg.client.name}
            </Link>
          )}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-5">
        {isLoading ? <Loader2 className="animate-spin text-gray-300" size={20}/> : isError ? (
          <p className="text-sm text-red-600" role="alert">{errorText(error)}</p>
        ) : (
          <>
            <p className="text-sm text-gray-800 whitespace-pre-wrap break-words leading-relaxed">{data?.text || '(Este correo no tiene texto)'}</p>
            {!!data?.attachments?.length && (
              <div className="mt-5 pt-4 border-t border-gray-100">
                <p className="text-xs font-semibold text-gray-500 mb-1 flex items-center gap-1"><Paperclip size={12}/> Adjuntos</p>
                <ul className="text-sm text-gray-700 space-y-0.5">
                  {data.attachments.map((a, i) => <li key={i}>{a.name} <span className="text-xs text-gray-400">({Math.max(1, Math.round(a.size / 1024))} KB)</span></li>)}
                </ul>
                <p className="text-xs text-gray-400 mt-1">Los archivos están en tu buzón; aquí solo se muestra el nombre.</p>
              </div>
            )}
          </>
        )}
        {folder === 'inbox' && data && <div className="-mx-5 mt-6"><ReplyBox key={`${msg.uid}-${data.key}`} msg={msg} initial={data.draft} draftKey={data.key} replyTo={data.reply_to}/></div>}
      </div>
    </div>
  );
}

/** Correos: los últimos recibidos y enviados del buzón del negocio. Los de un cliente quedan además guardados en su ficha. */
export default function EmailsPage() {
  const qc = useQueryClient();
  const [folder, setFolder] = useState<Folder>('inbox');
  const [onlyClients, setOnlyClients] = useState(false);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<Msg | null>(null);
  const [onlyDrafts, setOnlyDrafts] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);

  const { data, isLoading, isError, error, isFetching } = useQuery<{ account: string; messages: Msg[] }>({
    queryKey: ['email-mailbox', folder],
    queryFn: () => api.get('/email-inbox/mailbox', { params: { folder, limit: 80 } }).then(r => r.data),
    refetchInterval: 5 * 60_000, retry: false,
  });
  const sync = useMutation({
    mutationFn: () => api.post('/email-inbox/sync', {}).then(r => r.data),
    onSettled: () => qc.invalidateQueries({ queryKey: ['email-mailbox'] }),
  });

  const q = search.trim().toLowerCase();
  const removeMany = useMutation({
    mutationFn: async () => { for (const uid of picked) await api.delete('/email-inbox/message', { params: { folder, uid } }); },
    onSettled: () => { setPicked([]); setOpen(null); qc.invalidateQueries({ queryKey: ['email-mailbox'] }); },
    onError: (e: any) => { void ask(`No se han podido borrar todos: ${e?.response?.data?.message ?? e?.message ?? 'error desconocido'}`, 'Entendido'); },
  });
  const drafts = (data?.messages ?? []).filter(m => m.draft === 'ready').length;
  const list = (data?.messages ?? []).filter(m => (!onlyClients || m.client) && (!onlyDrafts || m.draft === 'ready') && (!q || `${m.subject} ${who(m.from)} ${who(m.to)} ${m.client?.name ?? ''}`.toLowerCase().includes(q)));
  const fromClients = (data?.messages ?? []).filter(m => m.client).length;

  return (
    <div className="glass-pane flex">
      <div className={`w-full lg:w-[420px] shrink-0 border-r border-gray-100 flex flex-col bg-white ${open ? 'hidden lg:flex' : 'flex'}`}>
        <div className="p-4 border-b border-gray-100">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="min-w-0">
              <h1 className="font-bold text-gray-900 flex items-center gap-2"><Mail size={17}/> Correos</h1>
              {data?.account && <p className="text-xs text-gray-400 truncate">{data.account}</p>}
            </div>
            <button type="button" disabled={sync.isPending || isFetching} className="btn-ghost text-xs py-1.5 px-2 shrink-0" title="Volver a leer el buzón y guardar en las fichas los correos de clientes"
              onClick={() => sync.mutate()}>
              <RefreshCw size={13} className={sync.isPending || isFetching ? 'animate-spin' : ''}/> Actualizar
            </button>
          </div>
          <div className="inline-flex rounded-lg border border-gray-200 overflow-hidden text-sm mb-3" role="group" aria-label="Carpeta">
            {([['inbox', 'Recibidos'], ['sent', 'Enviados']] as const).map(([k, label]) => (
              <button key={k} type="button" aria-pressed={folder === k} onClick={() => { setFolder(k); setOpen(null); setPicked([]); setOnlyDrafts(false); }}
                className={`px-3 py-1.5 ${folder === k ? 'font-semibold text-white' : 'text-gray-600 hover:bg-gray-50'}`}
                style={folder === k ? { background: 'var(--primary)' } : undefined}>
                {label}
              </button>
            ))}
          </div>
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"/>
            <input value={search} onChange={e => setSearch(e.target.value)} className="input pl-8 text-sm py-2" placeholder="Buscar por asunto, persona o cliente…" aria-label="Buscar correos"/>
          </div>
          <label className="flex items-center gap-2 text-xs text-gray-600 mt-2 cursor-pointer">
            <input type="checkbox" checked={onlyClients} onChange={e => setOnlyClients(e.target.checked)}/>
            Solo los de clientes ({fromClients})
          </label>
          {folder === 'inbox' && (
            <label className="flex items-center gap-2 text-xs text-gray-600 mt-1 cursor-pointer">
              <input type="checkbox" checked={onlyDrafts} onChange={e => setOnlyDrafts(e.target.checked)}/>
              Con borrador de respuesta listo ({drafts})
            </label>
          )}
          {picked.length > 0 && (
            <div className="flex items-center gap-2 mt-2">
              <button type="button" disabled={removeMany.isPending} className="btn-ghost text-xs py-1.5 px-3 text-red-600"
                onClick={async () => { if (await ask(`¿Borrar ${picked.length === 1 ? 'el correo marcado' : `los ${picked.length} correos marcados`}? Se mueven a la papelera de tu buzón.`, 'Borrar', true)) removeMany.mutate(); }}>
                {removeMany.isPending ? <Loader2 size={13} className="animate-spin"/> : <Trash2 size={13}/>} Borrar {picked.length} {picked.length === 1 ? 'marcado' : 'marcados'}
              </button>
              <button type="button" className="btn-ghost text-xs py-1.5 px-2" onClick={() => setPicked([])}>Quitar marcas</button>
            </div>
          )}
          {sync.data && sync.data.ok && sync.data.saved > 0 && <p className="text-xs text-emerald-700 mt-2">{sync.data.saved} {sync.data.saved === 1 ? 'correo guardado' : 'correos guardados'} en fichas de clientes.</p>}
          {sync.data && !sync.data.ok && <p className="text-xs text-red-600 mt-2" role="alert">{sync.data.error}</p>}
        </div>

        <div className="flex-1 overflow-y-auto">
          {isLoading ? (
            <div className="p-6"><Loader2 className="animate-spin text-gray-300" size={20}/></div>
          ) : isError ? (
            <p className="p-5 text-sm text-red-600" role="alert">{errorText(error)}</p>
          ) : list.length === 0 ? (
            <p className="p-6 text-sm text-gray-400">{(data?.messages ?? []).length === 0 ? 'No hay correos en esta carpeta.' : 'Ningún correo coincide con el filtro.'}</p>
          ) : list.map(m => (
            <div key={m.uid} className={`flex items-start border-b border-gray-50 hover:bg-gray-50 ${open?.uid === m.uid ? 'bg-gray-50' : ''}`}>
            <input type="checkbox" className="mt-4 ml-3 shrink-0" checked={picked.includes(m.uid)} aria-label={`Marcar el correo «${m.subject}»`}
              onChange={e => setPicked(p => (e.target.checked ? [...p, m.uid] : p.filter(x => x !== m.uid)))}/>
            <button type="button" onClick={() => setOpen(m)} aria-current={open?.uid === m.uid}
              className="flex-1 min-w-0 text-left px-3 py-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className={`text-sm truncate ${m.unread ? 'font-bold text-gray-900' : 'font-medium text-gray-700'}`}>{folder === 'sent' ? `Para: ${who(m.to)}` : who(m.from)}</span>
                <span className="text-[11px] text-gray-400 shrink-0">{day(m.date)}</span>
              </div>
              <p className={`text-sm truncate mt-0.5 ${m.unread ? 'text-gray-900' : 'text-gray-600'}`}>{m.subject}</p>
              <div className="flex items-center gap-2 mt-1">
                {m.client && <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-violet-100 text-violet-700 truncate max-w-[220px]">Cliente: {m.client.name}</span>}
                {m.draft === 'ready' && <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">Borrador listo</span>}
                {m.draft === 'sent' && <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700">Respondido</span>}
                {m.has_attachments && <Paperclip size={11} className="text-gray-400" aria-label="Con adjuntos"/>}
                {m.unread && <span className="w-2 h-2 rounded-full bg-blue-500" aria-label="Sin leer"/>}
              </div>
            </button>
            </div>
          ))}
        </div>
        <p className="px-4 py-2 text-[11px] text-gray-400 border-t border-gray-100">
          Solo lectura: abrir un correo aquí no lo marca como leído en tu buzón. Se muestran los últimos 80.
        </p>
      </div>

      <div className={`flex-1 min-w-0 bg-white ${open ? 'flex' : 'hidden lg:flex'}`}>
        {open ? <Reader folder={folder} msg={open} onBack={() => setOpen(null)}/> : (
          <div className="flex-1 flex flex-col items-center justify-center text-gray-400 gap-2">
            <Mail size={36} className="opacity-30"/>
            <p className="text-sm">Elige un correo para leerlo</p>
          </div>
        )}
      </div>
    </div>
  );
}

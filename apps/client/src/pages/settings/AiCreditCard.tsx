import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { AlertTriangle, ExternalLink, Loader2, Save, ShieldCheck, Wallet } from 'lucide-react';

interface Credit {
  set: boolean; amount?: number; since?: string; spent?: number; balance?: number; low?: boolean; tracking?: boolean;
  topup_url: string; alert_below: number; backup: boolean; currency: string;
  problem: { why: 'credit' | 'key'; reason: string; at: string; backup: boolean } | null;
}
const usd = (n: number) => `${n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} US$`;
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const errorText = (e: any) => { const m = e?.response?.data?.message; return Array.isArray(m) ? m.join(' ') : (m ?? 'No se ha podido guardar.'); };
function useCredit() {
  return useQuery<Credit>({ queryKey: ['ai-credit'], queryFn: () => api.get('/costs/ai-credit').then(r => r.data), retry: false, refetchInterval: 120_000 });
}
const PROBLEM = { credit: 'OpenAI ha dicho que la cuenta no tiene crédito', key: 'OpenAI ha rechazado la clave guardada' };

/** Franja de arriba del Dashboard: saldo estimado de OpenAI. Solo la ve el administrador. */
export function AiCreditBar() {
  const { data } = useCredit();
  if (!data || (!data.set && !data.problem)) return null;
  const bad = !!data.problem || (data.set && (data.balance ?? 0) <= 0);
  const low = !bad && !!data.low;
  const tone = bad ? 'bg-red-50 border-red-200 text-red-800' : low ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-white/70 border-white text-gray-700';
  return (
    <div className={`rounded-xl border px-4 py-2.5 flex items-center gap-3 flex-wrap text-sm ${tone}`} role={bad || low ? 'alert' : undefined}>
      {bad || low ? <AlertTriangle size={16} className="shrink-0"/> : <Wallet size={16} className="shrink-0 text-gray-400"/>}
      <span>
        {data.problem ? <strong>{PROBLEM[data.problem.why]}.</strong> : <>Saldo de OpenAI: <strong>{usd(data.balance ?? 0)}</strong> <span className="opacity-70">(estimado)</span></>}
        {data.problem && data.set && <> Saldo estimado: <strong>{usd(data.balance ?? 0)}</strong>.</>}
        {low && ' Queda poco.'}
        {data.problem && (data.problem.backup ? ' El agente contesta con la IA de apoyo de Google.' : ' El agente no está contestando.')}
      </span>
      <a href={data.topup_url} target="_blank" rel="noopener noreferrer" className="ml-auto font-semibold inline-flex items-center gap-1 hover:underline">Añadir crédito <ExternalLink size={13}/></a>
      <Link to="/settings?tab=integrations" className="font-semibold hover:underline">Configuración</Link>
    </div>
  );
}

/** Configuración → Integraciones: saldo de OpenAI arriba, añadir crédito, aviso por correo e IA de apoyo. */
export default function AiCreditCard({ google, onSaved }: { google?: { configured?: boolean; key_preview?: string }; onSaved?: () => void }) {
  const qc = useQueryClient();
  const { data, isLoading } = useCredit();
  const [amount, setAmount] = useState('');
  const [alertBelow, setAlertBelow] = useState('');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [gkey, setGkey] = useState('');
  const [gnote, setGnote] = useState<{ ok: boolean; text: string } | null>(null);
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.put('/costs/ai-credit', body).then(r => r.data as Credit),
    onSuccess: d => { qc.setQueryData(['ai-credit'], d); setAmount(''); setAlertBelow(''); setNote({ ok: true, text: 'Guardado.' }); },
    onError: e => setNote({ ok: false, text: errorText(e) }),
  });
  const gsave = useMutation({
    mutationFn: async () => {
      const saved = !!gkey.trim();
      if (saved) await api.post('/admin/config/google-ai', { api_key: gkey.trim() });
      const test = await api.post('/admin/config/test/google-ai', {}).then(r => r.data as { ok: boolean; model?: string; error?: string });
      return { ...test, saved };
    },
    onSuccess: r => {
      setGkey('');
      // Guardar y probar son dos cosas: la clave queda guardada aunque la prueba no salga.
      const pre = r.saved ? 'Clave guardada. ' : '';
      setGnote(r.ok ? { ok: true, text: `${pre}Funciona: Google ha contestado a la prueba.` } : { ok: false, text: `${pre}La prueba no ha salido: ${r.error ?? 'Google no ha contestado.'}` });
      qc.invalidateQueries({ queryKey: ['ai-credit'] }); onSaved?.();
    },
    onError: e => setGnote({ ok: false, text: errorText(e) }),
  });
  if (isLoading || !data) return null;
  const bad = !!data.problem || (data.set && (data.balance ?? 0) <= 0);
  const low = !bad && !!data.low;

  return (
    <div className="border border-gray-100 rounded-xl p-5 space-y-4">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <p className="text-xs font-semibold text-gray-400 uppercase">Saldo actual de OpenAI (ChatGPT)</p>
          <p className={`text-3xl font-bold mt-1 ${bad ? 'text-red-600' : low ? 'text-amber-600' : 'text-gray-900'}`}>{data.set ? usd(data.balance ?? 0) : 'Sin anotar'}</p>
          {data.set
            ? <p className="text-xs text-gray-500 mt-1">Estimado: {usd(data.amount ?? 0)} anotados el {when(data.since)}, menos {usd(data.spent ?? 0)} gastados desde entonces por este programa.</p>
            : <p className="text-xs text-gray-500 mt-1">Anota abajo el saldo que marca tu cuenta de OpenAI y el programa irá restando lo que gasta.</p>}
        </div>
        <a href={data.topup_url} target="_blank" rel="noopener noreferrer" className="btn-primary text-sm"><Wallet size={15}/> Añadir crédito en OpenAI <ExternalLink size={13}/></a>
      </div>

      {data.problem && (
        <p className="text-sm rounded-lg bg-red-50 border border-red-200 text-red-800 px-3 py-2" role="alert">
          <strong>{PROBLEM[data.problem.why]}</strong> ({when(data.problem.at)}). {data.problem.backup ? 'El agente contestó con la IA de apoyo de Google.' : 'El agente no pudo contestar.'}
          {data.problem.reason && <span className="block text-xs mt-1 opacity-80">{data.problem.reason}</span>}
        </p>
      )}
      {data.set && data.tracking === false && <p className="text-xs text-amber-700">El control de costes no está guardando el gasto, así que el saldo no baja solo.</p>}

      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <label className="label" htmlFor="ai-credit-amount">Cantidad en dólares</label>
          <input id="ai-credit-amount" className="input" inputMode="decimal" placeholder="Por ejemplo: 20" value={amount} onChange={e => setAmount(e.target.value)}/>
          <div className="flex gap-2 mt-2 flex-wrap">
            <button type="button" className="btn-primary text-xs py-1.5 px-3" disabled={!amount.trim() || save.isPending} onClick={() => save.mutate({ amount, mode: 'add' })}>
              {save.isPending ? <Loader2 size={12} className="animate-spin"/> : <Save size={13}/>} He añadido este crédito
            </button>
            <button type="button" className="btn-ghost text-xs py-1.5 px-3" disabled={!amount.trim() || save.isPending} onClick={() => save.mutate({ amount, mode: 'set' })}>Es el saldo que marca OpenAI</button>
          </div>
          <p className="text-xs text-gray-400 mt-2">El crédito se compra en la página de OpenAI (botón de arriba). OpenAI no deja leer el saldo desde fuera: por eso se anota aquí y se va restando. No cuenta lo que gastes con esa cuenta en otros programas.</p>
        </div>
        <div>
          <label className="label" htmlFor="ai-credit-alert">Avisarme por correo cuando queden menos de (dólares)</label>
          <div className="flex gap-2">
            <input id="ai-credit-alert" className="input" inputMode="decimal" placeholder={String(data.alert_below)} value={alertBelow} onChange={e => setAlertBelow(e.target.value)}/>
            <button type="button" className="btn-ghost text-xs px-3 shrink-0" disabled={!alertBelow.trim() || save.isPending} onClick={() => save.mutate({ alert_below: alertBelow })}>Guardar</button>
          </div>
          <p className="text-xs text-gray-400 mt-2">Ahora avisa por debajo de {usd(data.alert_below)}. Además, si OpenAI rechaza una consulta por falta de crédito, te llega un correo en el momento.</p>
        </div>
      </div>
      {note && <p className={`text-xs ${note.ok ? 'text-emerald-700' : 'text-red-600'}`} role="status">{note.text}</p>}

      <div className="border-t border-gray-100 pt-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <p className="font-semibold text-sm text-gray-900 flex items-center gap-1.5"><ShieldCheck size={15} className="text-gray-400"/> IA de apoyo (Google)</p>
          <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${google?.configured ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>{google?.configured ? 'Configurada' : 'Sin configurar'}</span>
        </div>
        <p className="text-xs text-gray-500 mt-1">Si OpenAI se queda sin crédito o deja de responder, el agente de WhatsApp y del chat de la web contesta con la IA de Google en vez de quedarse callado. Solo se usa en ese caso.{google?.key_preview ? ` Clave guardada: ${google.key_preview}` : ''}</p>
        <div className="flex gap-2 mt-2 flex-wrap">
          <label className="sr-only" htmlFor="google-ai-key">Clave de Google AI</label>
          <input id="google-ai-key" className="input flex-1 min-w-[220px]" type="password" autoComplete="off" placeholder={google?.configured ? 'Pega aquí una clave nueva para cambiarla' : 'Clave de Google AI Studio'} value={gkey} onChange={e => setGkey(e.target.value)}/>
          <button type="button" className="btn-primary text-xs py-1.5 px-3" disabled={gsave.isPending || (!gkey.trim() && !google?.configured)} onClick={() => gsave.mutate()}>
            {gsave.isPending ? <Loader2 size={12} className="animate-spin"/> : <Save size={13}/>} {gkey.trim() ? 'Guardar y probar' : 'Probar'}
          </button>
        </div>
        <p className="text-xs text-gray-400 mt-2">La clave se crea gratis en <a className="underline" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Google AI Studio</a>.</p>
        {gnote && <p className={`text-xs mt-1 ${gnote.ok ? 'text-emerald-700' : 'text-red-600'}`} role="status">{gnote.text}</p>}
      </div>
    </div>
  );
}

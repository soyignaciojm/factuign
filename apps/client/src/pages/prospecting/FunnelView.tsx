import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ChevronRight, Info } from 'lucide-react';

export interface Funnel { businesses: number; with_email: number; in_campaign: number; emailed: number; emails_sent: number; clicked: number; replied: number; unsubscribed: number; not_interested: number; appointments: number; clients: number; were_clients?: number }
export interface PerCost { per_business: number | null; per_reply: number | null; per_appointment: number | null; per_client: number | null }
export interface CampaignResult { id: string; name: string; funnel: Funnel; reply_rate: number | null; click_rate: number | null; unsub_rate: number | null; enough: boolean; missing: number }
export interface SearchFunnel {
  id: string; name: string; created_at: string; status: string;
  cost: { search: number; scoring: number | null; emails: number | null; total: number };
  funnel: Funnel; per: PerCost; reply_rate: number | null; campaigns: CampaignResult[];
  compare: { verdict: 'sin_envios' | 'pocos_datos' | 'empate' | 'ganadora'; text: string; best?: string; worst?: string };
}
export interface FunnelData { min_sample: number; detailed: boolean; searches: SearchFunnel[]; totals: { funnel: Funnel; cost: number; per: PerCost; reply_rate: number | null } }

export const usd = (n: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n) || 0);
/** Un coste por unidad: sin ninguna unidad todavía no hay cifra que dar. */
export const per = (n: number | null) => (n == null ? '—' : usd(n));
export const pct = (n: number | null) => (n == null ? '—' : `${String(n).replace('.', ',')} %`);

/** Solo lo ve el administrador (la ruta entera de Prospección es suya). Si falla, quien lo use no pinta nada. */
export function useFunnel(enabled = true) {
  return useQuery<FunnelData>({ queryKey: ['prospecting-funnel'], queryFn: () => api.get('/prospecting/funnel').then(r => r.data), retry: false, staleTime: 30000, enabled });
}

function Step({ n, label, last = false }: { n: number; label: string; last?: boolean }) {
  return (
    <>
      <div className="text-center min-w-[64px]">
        <p className="text-lg font-bold text-gray-900 leading-tight" style={{ fontFamily: 'DM Mono, monospace' }}>{n}</p>
        <p className="text-[11px] text-gray-500 leading-tight">{label}</p>
      </div>
      {!last && <ChevronRight size={14} className="text-gray-300 shrink-0"/>}
    </>
  );
}

/** El recorrido de una búsqueda, de los negocios encontrados a los clientes, y lo que cuesta cada paso. */
export function SearchFunnelCard({ s, detailed, min }: { s: SearchFunnel; detailed: boolean; min: number }) {
  const f = s.funnel;
  return (
    <div className="mt-4 rounded-xl border border-gray-200/80 bg-white/50 p-4 space-y-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Resultados</p>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-3">
        <Step n={f.businesses} label="negocios"/>
        <Step n={f.in_campaign} label="en campaña"/>
        <Step n={f.emailed} label="con correo enviado"/>
        <Step n={f.clicked} label="pulsaron"/>
        <Step n={f.replied} label="respondieron"/>
        <Step n={f.appointments} label="con cita"/>
        <Step n={f.clients} label="clientes" last/>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-2 text-sm">
        <div><p className="text-xs text-gray-500">Gastado en total</p><p className="font-semibold text-gray-900">{usd(s.cost.total)}</p></div>
        <div><p className="text-xs text-gray-500">Por negocio encontrado</p><p className="font-semibold text-gray-900">{per(s.per.per_business)}</p></div>
        <div><p className="text-xs text-gray-500">Por respuesta</p><p className="font-semibold text-gray-900">{per(s.per.per_reply)}</p></div>
        <div><p className="text-xs text-gray-500">Por cliente</p><p className="font-semibold text-gray-900">{per(s.per.per_client)}</p></div>
      </div>
      <p className="text-xs text-gray-500">
        Buscar: {usd(s.cost.search)}{detailed ? <> · puntuar: {usd(s.cost.scoring ?? 0)} · crear campañas y correos: {usd(s.cost.emails ?? 0)}</> : <> · la inteligencia artificial de esta búsqueda todavía no se puede separar (falta la migración 044)</>}.
        {f.unsubscribed > 0 && <> Bajas: {f.unsubscribed}.</>}
        {(f.were_clients ?? 0) > 0 && <> {f.were_clients === 1 ? '1 negocio ya era cliente' : `${f.were_clients} negocios ya eran clientes`} antes de encontrarlo: no cuenta como conseguido.</>}
      </p>
      {s.campaigns.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-gray-400 uppercase"><th className="pb-1.5 font-semibold">Campaña de correo</th><th className="pb-1.5 font-semibold text-right">Enviado a</th><th className="pb-1.5 font-semibold text-right">Pulsaron</th><th className="pb-1.5 font-semibold text-right">Respondieron</th><th className="pb-1.5 font-semibold text-right">Bajas</th></tr></thead>
            <tbody>
              {s.campaigns.map(c => (
                <tr key={c.id} className="border-t border-gray-100">
                  <td className="py-1.5 text-gray-800">{c.name}{s.compare.best === c.id && <span className="ml-2 badge-paid">más respuestas</span>}{!c.enough && c.funnel.emailed > 0 && <span className="ml-2 text-xs text-amber-700">faltan {c.missing} para comparar</span>}</td>
                  <td className="py-1.5 text-right text-gray-700">{c.funnel.emailed}</td>
                  <td className="py-1.5 text-right text-gray-700">{c.funnel.clicked}</td>
                  <td className="py-1.5 text-right text-gray-900 font-medium">{c.funnel.replied}{c.funnel.emailed > 0 && <span className="font-normal text-gray-500"> · {pct(c.reply_rate)}</span>}</td>
                  <td className="py-1.5 text-right text-gray-700">{c.funnel.unsubscribed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {s.campaigns.length > 0 && <p className="text-xs text-gray-600 flex gap-1.5"><Info size={13} className="shrink-0 mt-0.5 text-gray-400"/> {s.compare.text}{s.compare.verdict !== 'pocos_datos' && s.compare.verdict !== 'sin_envios' ? '' : ` Mínimo: ${min} negocios por campaña.`}</p>}
    </div>
  );
}

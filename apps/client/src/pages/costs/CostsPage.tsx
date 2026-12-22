import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { Coins, Bot, MessageSquare, Users, Loader2, Lock, Info, Radar } from 'lucide-react';
import { money, type CostTotal } from './CostLine';
import { CHANNELS, channelRows, type CostsExtra } from '@/pages/dashboard/DashboardCosts';
import { useFunnel, per as perUnit } from '@/pages/prospecting/FunnelView';

interface Person extends CostTotal { conversation_id: string | null; client_id: string | null; client_name: string | null; name: string; channel: 'web' | 'whatsapp' | null; gone: boolean; last: string }
interface Summary extends Partial<CostsExtra> {
  ready: boolean; message?: string; from: string; to: string;
  totals: CostTotal[];
  by_day: { day: string; currency: string; ai: number; whatsapp: number; search?: number }[];
  by_kind: { source: 'ai' | 'whatsapp' | 'apify'; kind: string; currency: string; amount: number; count: number }[];
  by_model: { model: string; currency: string; amount: number; count: number; tokens_in: number; tokens_cached: number; tokens_out: number }[];
  people: Person[];
  ai_per_conversation: number; conversations_with_ai: number;
}

/** Para qué se usó la IA o qué tipo de plantilla era, dicho en llano. */
const KIND: Record<string, string> = {
  'ai|agente': 'Respuestas del agente a los clientes',
  'ai|ficha': 'Rellenar la ficha del contacto',
  'ai|resumen_cita': 'Resumen del motivo de una videollamada',
  'ai|audio': 'Pasar a texto las notas de voz',
  'ai|conocimiento': 'Buscar en la base de conocimiento',
  'ai|correo': 'Borradores de respuesta a correos',
  'ai|correo_filtro': 'Correos: comprobar si piden información (antes del borrador)',
  'ai|informe': 'Informes de reunión',
  'ai|campana': 'Análisis de campañas',
  'apify|prospeccion_busqueda': 'Prospección: buscar negocios (Apify)',
  'ai|prospeccion': 'Prospección: puntuar negocios y preparar el guion',
  'ai|prospeccion_correos': 'Prospección: crear campañas y correos con el asistente',
  'whatsapp|marketing': 'Plantillas de promoción',
  'whatsapp|utility': 'Plantillas de aviso (recordatorios, facturas)',
  'whatsapp|authentication': 'Plantillas de verificación',
  'whatsapp|service': 'Mensajes de atención (respuestas dentro de las 24 h)',
  'whatsapp|plantilla': 'Plantillas de WhatsApp',
};

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function ranges() {
  const now = new Date();
  const ago = (n: number) => { const d = new Date(now); d.setDate(d.getDate() - n); return d; };
  return [
    { key: 'month', label: 'Este mes', from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: iso(now) },
    { key: 'prev', label: 'Mes pasado', from: iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: iso(new Date(now.getFullYear(), now.getMonth(), 0)) },
    { key: '7', label: 'Últimos 7 días', from: iso(ago(6)), to: iso(now) },
    { key: '30', label: 'Últimos 30 días', from: iso(ago(29)), to: iso(now) },
    { key: '90', label: 'Últimos 90 días', from: iso(ago(89)), to: iso(now) },
  ];
}

function Kpi({ label, value, hint, Icon }: { label: string; value: string; hint?: string; Icon: any }) {
  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">{label}</p>
          <p className="text-2xl font-bold text-gray-900 mt-1" style={{ fontFamily: 'DM Mono, monospace' }}>{value}</p>
          {hint && <p className="text-xs text-gray-500 mt-1">{hint}</p>}
        </div>
        <div className="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: 'color-mix(in srgb, var(--primary) 12%, transparent)' }}>
          <Icon size={20} style={{ color: 'var(--primary)' }}/>
        </div>
      </div>
    </div>
  );
}

export default function CostsPage() {
  const options = useMemo(ranges, []);
  const [range, setRange] = useState('month');
  const r = options.find(o => o.key === range) ?? options[0];
  const { data, isLoading, error } = useQuery<Summary>({
    queryKey: ['costs-summary', r.from, r.to],
    queryFn: () => api.get('/costs/summary', { params: { from: r.from, to: r.to } }).then(x => x.data),
    retry: false, refetchInterval: 120000,
  });

  if ((error as any)?.response?.status === 403) return (
    <div className="p-6"><div className="card p-8 text-center max-w-md mx-auto">
      <Lock size={22} className="mx-auto text-gray-400 mb-3"/>
      <p className="text-sm text-gray-700 font-medium">Los costes solo los puede ver el administrador.</p>
    </div></div>
  );

  // Moneda principal: la de la IA (USD). Si las plantillas se cobran en otra, sale en su propia línea.
  const main = data?.totals?.find(t => t.currency === 'USD') ?? data?.totals?.[0];
  const cur = main?.currency ?? 'USD';
  const others = (data?.totals ?? []).filter(t => t.currency !== cur);
  const days = (data?.by_day ?? []).filter(d => d.currency === cur).map(d => ({ ...d, label: `${d.day.slice(8, 10)}/${d.day.slice(5, 7)}` }));
  const people = data?.people ?? [];
  const pr = data?.prospecting;
  const funnel = useFunnel(!!pr && pr.total > 0);
  const searchCost = main?.search ?? 0;

  return (
    <div className="p-6 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2"><Coins size={20}/> Costes</h1>
          <p className="text-sm text-gray-500 mt-0.5">Lo que cuesta la inteligencia artificial, las plantillas de WhatsApp y las búsquedas de Prospección. Solo lo ves tú, como administrador.</p>
        </div>
        <select className="input w-auto" value={range} onChange={e => setRange(e.target.value)}>
          {options.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
        </select>
      </div>

      {isLoading && <div className="card p-10 flex justify-center"><Loader2 className="animate-spin text-gray-400"/></div>}

      {data && !data.ready && (
        <div className="card p-5 flex gap-3 border border-amber-200 bg-amber-50/70">
          <Info size={18} className="text-amber-600 flex-shrink-0 mt-0.5"/>
          <div className="text-sm text-amber-900">
            <p className="font-semibold">Falta un paso para empezar a guardar los costes</p>
            <p className="mt-1">{data.message} En cuanto esté hecho, cada consulta a la IA y cada plantilla enviada quedará apuntada aquí.</p>
          </div>
        </div>
      )}

      {data?.ready && (<>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <Kpi Icon={Coins} label="Total" value={money(main?.total ?? 0, cur)} hint={`Del ${data.from.slice(8, 10)}/${data.from.slice(5, 7)} al ${data.to.slice(8, 10)}/${data.to.slice(5, 7)}${searchCost > 0 ? ` · incluye ${money(searchCost, cur)} de búsquedas de negocios` : ''}`}/>
          <Kpi Icon={Bot} label="Inteligencia artificial" value={money(main?.ai ?? 0, cur)} hint={`${main?.ai_calls ?? 0} consultas`}/>
          <Kpi Icon={MessageSquare} label="WhatsApp de pago" value={money(main?.whatsapp ?? 0, cur)} hint={`${main?.templates ?? 0} mensajes cobrados por YCloud`}/>
          <Kpi Icon={Users} label="IA por conversación" value={money(data.ai_per_conversation, 'USD')} hint={`Media de ${data.conversations_with_ai} conversaciones`}/>
        </div>

        {others.map(t => (
          <div key={t.currency} className="card p-4 text-sm text-gray-700">
            Además, en {t.currency}: <b>{money(t.total, t.currency)}</b> ({t.templates} plantillas de WhatsApp{t.ai_calls ? ` y ${t.ai_calls} consultas a la IA` : ''}). No se suma al total de arriba porque es otra moneda.
          </div>
        ))}

        {(main?.total ?? 0) === 0 && others.length === 0 ? (
          <div className="card p-8 text-center text-sm text-gray-500">Todavía no hay ningún coste apuntado en estas fechas. Se empieza a contar desde que se activó este control; lo anterior no se puede recuperar.</div>
        ) : (<>
          <div className="card p-5">
            <h2 className="text-sm font-semibold text-gray-700 mb-4">Coste por día ({cur})</h2>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={days}>
                <XAxis dataKey="label" tick={{ fontSize: 11 }} axisLine={false} tickLine={false}/>
                <YAxis tick={{ fontSize: 11 }} axisLine={false} tickLine={false} width={48}/>
                <Tooltip formatter={(v: any, n: any) => [money(Number(v), cur), n]} contentStyle={{ borderRadius: 8, border: '1px solid #e5e7eb', fontSize: 12 }}/>
                <Legend wrapperStyle={{ fontSize: 12 }}/>
                <Bar dataKey="ai" name="Inteligencia artificial" stackId="a" fill="var(--primary)"/>
                {days.some(d => (d.search ?? 0) > 0) && <Bar dataKey="search" name="Búsquedas de negocios" stackId="a" fill="#f59e0b"/>}
                <Bar dataKey="whatsapp" name="WhatsApp de pago" stackId="a" fill="#10b981" radius={[4, 4, 0, 0]}/>
              </BarChart>
            </ResponsiveContainer>
          </div>

          {pr && pr.total > 0 && (
            <div className="card p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
                <h2 className="text-sm font-semibold text-gray-700 flex items-center gap-2"><Radar size={16}/> Prospección</h2>
                <Link to="/prospeccion" className="text-xs font-medium hover:underline" style={{ color: 'var(--primary)' }}>Ir a Prospección</Link>
              </div>
              <table className="w-full text-sm"><tbody>
                <tr><td className="py-2 text-gray-700">Buscar negocios (Apify)</td><td className="py-2 text-right text-gray-500 whitespace-nowrap">{pr.searches} {pr.searches === 1 ? 'búsqueda' : 'búsquedas'}</td><td className="py-2 text-right font-medium text-gray-900 w-28">{money(pr.search, 'USD')}</td></tr>
                <tr className="border-t border-gray-100"><td className="py-2 text-gray-700">Puntuar negocios y preparar el guion (IA)</td><td className="py-2 text-right text-gray-500 whitespace-nowrap">{pr.scoring_calls} consultas</td><td className="py-2 text-right font-medium text-gray-900">{money(pr.scoring, 'USD')}</td></tr>
                <tr className="border-t border-gray-100"><td className="py-2 text-gray-700">Crear campañas y correos con el asistente (IA)</td><td className="py-2 text-right text-gray-500 whitespace-nowrap">{pr.emails_calls} consultas</td><td className="py-2 text-right font-medium text-gray-900">{money(pr.emails, 'USD')}</td></tr>
                <tr className="border-t border-gray-200"><td className="py-2 font-semibold text-gray-900">Total de Prospección</td><td/><td className="py-2 text-right font-bold text-gray-900">{money(pr.total, 'USD')}</td></tr>
              </tbody></table>
              {!!funnel.data?.searches.length && (
                <div className="mt-4 overflow-x-auto">
                  <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-1.5">Lo que ha dado cada búsqueda (desde que se hizo, no solo en estas fechas)</p>
                  <table className="w-full text-sm">
                    <thead><tr className="text-left text-xs text-gray-400 uppercase"><th className="pb-1.5 font-semibold">Búsqueda</th><th className="pb-1.5 font-semibold text-right">Gastado</th><th className="pb-1.5 font-semibold text-right">Negocios</th><th className="pb-1.5 font-semibold text-right">Con correo enviado</th><th className="pb-1.5 font-semibold text-right">Respondieron</th><th className="pb-1.5 font-semibold text-right">Clientes</th><th className="pb-1.5 font-semibold text-right">Por respuesta</th><th className="pb-1.5 font-semibold text-right">Por cliente</th></tr></thead>
                    <tbody>
                      {funnel.data.searches.filter(s => s.cost.total > 0 || s.funnel.businesses > 0).map(s => (
                        <tr key={s.id} className="border-t border-gray-100">
                          <td className="py-1.5 text-gray-800">{s.name}</td>
                          <td className="py-1.5 text-right font-medium text-gray-900">{money(s.cost.total, 'USD')}</td>
                          <td className="py-1.5 text-right text-gray-700">{s.funnel.businesses}</td>
                          <td className="py-1.5 text-right text-gray-700">{s.funnel.emailed}</td>
                          <td className="py-1.5 text-right text-gray-700">{s.funnel.replied}</td>
                          <td className="py-1.5 text-right text-gray-700">{s.funnel.clients}</td>
                          <td className="py-1.5 text-right text-gray-700">{perUnit(s.per.per_reply)}</td>
                          <td className="py-1.5 text-right text-gray-700">{perUnit(s.per.per_client)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="text-xs text-gray-400 mt-3">Enviar los correos de una campaña no tiene coste por mensaje. El coste de cada búsqueda es el que comunica Apify. Un negocio cuenta como cliente cuando su correo, su teléfono o su conversación de WhatsApp son los de un cliente. «—» significa que todavía no hay ninguno.{pr.detailed === false ? ' Falta ejecutar la migración 044 para repartir bien lo ya gastado entre puntuar y crear correos, y para saber qué inteligencia artificial gastó cada búsqueda.' : ''}</p>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="card p-5">
              <h2 className="text-sm font-semibold text-gray-700 mb-3">Por canal</h2>
              <table className="w-full text-sm">
                <tbody>
                  {channelRows(data.by_channel ?? []).map(c => {
                    const def = CHANNELS[c.channel] ?? { label: c.channel, unit: 'usos' };
                    return (
                      <tr key={`${c.channel}|${c.currency}`} className="border-t border-gray-100 first:border-0">
                        <td className="py-2 text-gray-700">{def.label}</td>
                        <td className="py-2 text-right text-gray-500 whitespace-nowrap">{c.count} {def.unit}</td>
                        <td className="py-2 text-right font-medium text-gray-900">{money(c.amount, c.currency)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="card p-5">
              <h2 className="text-sm font-semibold text-gray-700 mb-3">Mensajes y YCloud</h2>
              {data.messages ? (
                <table className="w-full text-sm"><tbody>
                  <tr><td className="py-2 text-gray-700 font-medium">Enviados por WhatsApp</td><td className="py-2 text-right font-semibold text-gray-900">{data.messages.whatsapp_sent}</td></tr>
                  <tr className="border-t border-gray-100"><td className="py-2 pl-4 text-gray-600">Respuestas del agente</td><td className="py-2 text-right text-gray-800">{data.messages.agent}</td></tr>
                  <tr className="border-t border-gray-100"><td className="py-2 pl-4 text-gray-600">Escritos a mano o automáticos</td><td className="py-2 text-right text-gray-800">{data.messages.manual}</td></tr>
                  <tr className="border-t border-gray-100"><td className="py-2 pl-4 text-gray-600">Plantillas</td><td className="py-2 text-right text-gray-800">{data.messages.templates}</td></tr>
                  <tr className="border-t border-gray-100"><td className="py-2 text-gray-700">En el chat de la web</td><td className="py-2 text-right text-gray-800">{data.messages.web}</td></tr>
                  <tr className="border-t border-gray-100"><td className="py-2 text-gray-700">Recibidos de clientes</td><td className="py-2 text-right text-gray-800">{data.messages.received}</td></tr>
                  <tr className="border-t border-gray-100"><td className="py-2 text-gray-700">Saldo en YCloud <a href="https://www.ycloud.com/console/#/app/billing/buyCredits" target="_blank" rel="noreferrer" className="ml-2 text-xs font-semibold hover:underline" style={{ color: 'var(--primary)' }}>Añadir crédito</a></td><td className="py-2 text-right text-gray-800">{data.ycloud ? money(data.ycloud.amount, data.ycloud.currency) : '—'}</td></tr>
                </tbody></table>
              ) : <p className="text-xs text-gray-400">No se han podido contar.</p>}
              <p className="text-xs text-gray-400 mt-3">«Cobrado por YCloud» es lo que YCloud comunica que cobra por cada mensaje entregado; los que marca como gratuitos (hasta ahora, las respuestas dentro de las 24 horas) no suman. No incluye la cuota de tu plan de YCloud, si la tienes.</p>
            </div>
            <div className="card p-5">
              <h2 className="text-sm font-semibold text-gray-700 mb-3">En qué se gasta</h2>
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-gray-400 uppercase"><th className="pb-2 font-semibold">Uso</th><th className="pb-2 font-semibold text-right">Veces</th><th className="pb-2 font-semibold text-right">Coste</th></tr></thead>
                <tbody>
                  {data.by_kind.map(k => (
                    <tr key={`${k.source}|${k.kind}|${k.currency}`} className="border-t border-gray-100">
                      <td className="py-2 text-gray-700">{KIND[`${k.source}|${k.kind}`] ?? (k.source === 'whatsapp' ? `Plantillas (${k.kind})` : k.kind)}</td>
                      <td className="py-2 text-right text-gray-500">{k.count}</td>
                      <td className="py-2 text-right font-medium text-gray-900">{money(k.amount, k.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="card p-5">
              <h2 className="text-sm font-semibold text-gray-700 mb-3">Por modelo de IA</h2>
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-gray-400 uppercase"><th className="pb-2 font-semibold">Modelo</th><th className="pb-2 font-semibold text-right">Consultas</th><th className="pb-2 font-semibold text-right">Con descuento</th><th className="pb-2 font-semibold text-right">Coste</th></tr></thead>
                <tbody>
                  {data.by_model.map(m => (
                    <tr key={`${m.model}|${m.currency}`} className="border-t border-gray-100">
                      <td className="py-2 text-gray-700">{m.model || '—'}</td>
                      <td className="py-2 text-right text-gray-500">{m.count}</td>
                      <td className="py-2 text-right text-gray-500">{m.tokens_in ? `${Math.round(100 * m.tokens_cached / m.tokens_in)} %` : '—'}</td>
                      <td className="py-2 text-right font-medium text-gray-900">{money(m.amount, m.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-xs text-gray-400 mt-3">«Con descuento» es la parte del texto que se repite de una consulta a otra y se cobra a una décima parte.</p>
            </div>
          </div>

          <div className="card p-5">
            <h2 className="text-sm font-semibold text-gray-700 mb-1">Por persona</h2>
            <p className="text-xs text-gray-500 mb-3">Lo que ha costado atender a cada cliente o contacto: las respuestas del agente y las plantillas que se le han enviado.</p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[640px]">
                <thead><tr className="text-left text-xs text-gray-400 uppercase">
                  <th className="pb-2 font-semibold">Persona</th><th className="pb-2 font-semibold text-right">Consultas IA</th><th className="pb-2 font-semibold text-right">Coste IA</th>
                  <th className="pb-2 font-semibold text-right">WhatsApp de pago</th><th className="pb-2 font-semibold text-right">Coste WhatsApp</th><th className="pb-2 font-semibold text-right">Total</th>
                </tr></thead>
                <tbody>
                  {people.map(p => (
                    <tr key={`${p.conversation_id ?? p.client_id}|${p.currency}`} className="border-t border-gray-100">
                      <td className="py-2">
                        {p.conversation_id && !p.gone
                          ? <Link to={`/whatsapp?conv=${p.conversation_id}`} className="text-gray-800 font-medium hover:underline">{p.name}</Link>
                          : p.client_id ? <Link to={`/clients/${p.client_id}`} className="text-gray-800 font-medium hover:underline">{p.name}</Link>
                            : <span className="text-gray-500">{p.name}</span>}
                        <span className="text-xs text-gray-400 ml-2">{p.client_name ? 'Cliente' : p.channel === 'web' ? 'Chat de la web' : p.channel === 'whatsapp' ? 'Contacto' : ''}</span>
                      </td>
                      <td className="py-2 text-right text-gray-500">{p.ai_calls}</td>
                      <td className="py-2 text-right text-gray-700">{money(p.ai, p.currency)}</td>
                      <td className="py-2 text-right text-gray-500">{p.templates}</td>
                      <td className="py-2 text-right text-gray-700">{money(p.whatsapp, p.currency)}</td>
                      <td className="py-2 text-right font-semibold text-gray-900">{money(p.total, p.currency)}</td>
                    </tr>
                  ))}
                  {people.length === 0 && <tr><td colSpan={6} className="py-4 text-center text-gray-400">Sin datos en estas fechas.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </>)}

        <p className="text-xs text-gray-400">
          El coste de la IA se calcula con lo que consume cada consulta y la tarifa pública de Claude, OpenAI o Google; el de las plantillas es el que comunica YCloud al entregarlas. Puede haber pequeñas diferencias con las facturas de cada proveedor.
        </p>
      </>)}
    </div>
  );
}

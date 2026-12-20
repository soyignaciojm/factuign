import DashboardCosts from './DashboardCosts';
import { AiCreditBar } from '@/pages/settings/AiCreditCard';
import DashboardAgenda from './DashboardAgenda';
import DashboardWhatsapp from './DashboardWhatsapp';
import DashboardTickets from './DashboardTickets';
import { AgentSetupCard } from '@/pages/settings/AgentSetup';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatCurrency, formatDate, statusBadgeClass, STATUS_LABELS } from '@/lib/utils';
import type { DashboardStats, Invoice } from '@/types';
import { TrendingUp, Clock, AlertTriangle, Percent } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';

function KPICard({ label, value, icon: Icon, color }: { label: string; value: string; icon: any; color: string }) {
  return (
    <div className="card p-5">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">{label}</p>
          <p className="text-2xl font-bold text-gray-900 mt-1" style={{ fontFamily: 'DM Mono, monospace' }}>{value}</p>
        </div>
        <div className="w-10 h-10 rounded-lg flex items-center justify-center" style={{ background: color + '18' }}>
          <Icon size={20} style={{ color }} />
        </div>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const { data: stats } = useQuery<DashboardStats>({
    queryKey: ['dashboard-stats'],
    queryFn: () => api.get('/dashboard/overview').then(r => r.data),
  });

  const { data: invoices } = useQuery<Invoice[]>({
    queryKey: ['recent-invoices'],
    queryFn: () => api.get('/invoices', { params: { limit: 8, sort: 'created_at:desc', type: 'invoice' } }).then(r => r.data?.data ?? []),
  });

  const { data: chartData } = useQuery({
    queryKey: ['revenue-chart'],
    queryFn: () => api.get('/dashboard/revenue').then(r => r.data),
  });

  return (
    <div className="p-6 space-y-6">
      <AiCreditBar/>
      <AgentSetupCard/>
      <div>
        <h1 className="text-xl font-bold text-gray-900">Dashboard</h1>
        <p className="text-sm text-gray-500 mt-0.5">Lo que tienes por delante y cómo va el negocio</p>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KPICard label="Ingresos este mes" icon={TrendingUp} color="var(--primary)"
          value={formatCurrency(stats?.revenue_this_month ?? 0)} />
        <KPICard label="Cobros recibidos" icon={TrendingUp} color="var(--color-success, #059669)"
          value={formatCurrency(stats?.revenue_received ?? 0)} />
        <KPICard label="Pendientes de pago" icon={Clock} color="var(--color-warning, #d97706)"
          value={String(stats?.invoices_pending ?? 0)} />
        <KPICard label="Tasa conversión" icon={Percent} color="var(--color-info, #6366f1)"
          value={`${(stats?.conversion_rate ?? 0).toFixed(1)}%`} />
      </div>

      <DashboardTickets/>

      <DashboardAgenda/>

      <DashboardWhatsapp/>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Gráfico de ingresos */}
        <div className="card p-5 lg:col-span-2">
          <h2 className="text-sm font-semibold text-gray-700 mb-4">Ingresos por mes ({new Date().getFullYear()})</h2>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={chartData ?? []}>
              <XAxis dataKey="month" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11 }} axisLine={false} tickLine={false}
                tickFormatter={(v) => `${v / 1000}k€`} />
              <Tooltip
                formatter={(v: any) => [formatCurrency(Number(v)), "Ingresos"]}
                contentStyle={{ borderRadius: 8, border: '1px solid #e5e7eb', fontSize: 12 }} />
              <Bar dataKey="amount" fill="var(--primary)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Alertas */}
        <div className="card p-5">
          <h2 className="text-sm font-semibold text-gray-700 mb-4">Estado</h2>
          <div className="space-y-3">
            {stats?.invoices_overdue ? (
              <div className="flex items-center gap-3 p-3 bg-red-50 rounded-lg border border-red-100">
                <AlertTriangle size={16} className="text-red-500 flex-shrink-0" />
                <div>
                  <p className="text-xs font-semibold text-red-700">{stats.invoices_overdue} factura{stats.invoices_overdue > 1 ? 's' : ''} vencida{stats.invoices_overdue > 1 ? 's' : ''}</p>
                  <p className="text-xs text-red-500">Requiere atención</p>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-3 p-3 bg-emerald-50 rounded-lg border border-emerald-100">
                <div className="w-4 h-4 rounded-full bg-emerald-400 flex-shrink-0" />
                <p className="text-xs font-semibold text-emerald-700">Sin facturas vencidas</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Últimas facturas */}
      <div className="card">
        <div className="px-5 py-4 border-b border-gray-100">
          <h2 className="text-sm font-semibold text-gray-700">Facturas recientes</h2>
        </div>
        <div className="divide-y divide-gray-50">
          {(invoices ?? []).map(inv => (
            <div key={inv.id} className="px-5 py-3.5 flex items-center gap-4 hover:bg-gray-50 transition-colors">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-gray-900">{inv.invoice_number}</p>
                <p className="text-xs text-gray-400">{inv.client?.name} · {formatDate(inv.created_at)}</p>
              </div>
              <span className={statusBadgeClass(inv.status)}>{STATUS_LABELS[inv.status]}</span>
              <span className="text-sm font-bold text-gray-900" style={{ fontFamily: 'DM Mono, monospace' }}>
                {formatCurrency(inv.total, inv.currency)}
              </span>
            </div>
          ))}
          {!invoices?.length && (
            <div className="px-5 py-10 text-center text-sm text-gray-400">Sin facturas aún</div>
          )}
        </div>
      </div>

      <DashboardCosts/>
    </div>
  );
}

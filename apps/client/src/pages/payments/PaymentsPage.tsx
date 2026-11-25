import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '@/lib/api';
import { formatCurrency, formatDate } from '@/lib/utils';
import {
  RefreshCw, Loader2, AlertTriangle, ChevronDown, ChevronRight,
  FileText, Repeat, Wallet, Percent, Landmark, Undo2, CircleDashed, HelpCircle,
} from 'lucide-react';

interface Row {
  id: string; date: string; category: string; label: string; detail: string;
  amount: number; fee: number; net: number; currency: string;
  original_amount: number | null; original_currency: string | null;
  invoice_number: string | null; mismatch: string | null;
}
interface Incomplete { id: string; date: string; label: string; detail: string; amount: number; currency: string; status: string; }
interface Ledger {
  account: { name: string; currency: string; live: boolean };
  balance: { available: { amount: number; currency: string }[]; pending: { amount: number; currency: string }[] };
  totals: { income: number; fees: number; refunds: number; net: number; payouts: number };
  truncated: boolean;
  rows: Row[];
  incomplete: Incomplete[];
}

const CATEGORIES: { key: string; title: string; hint: string; icon: any }[] = [
  { key: 'invoices',      title: 'Cobros de facturas de factuIGN',     hint: 'Pagos de facturas emitidas desde aquí',                    icon: FileText },
  { key: 'subscriptions', title: 'Suscripciones y ventas externas',    hint: 'Cobros que llegan de Systeme.io u otras plataformas',      icon: Repeat },
  { key: 'other_income',  title: 'Otros cobros',                       hint: 'Enlaces de pago y cobros directos que no son de factuIGN', icon: Wallet },
  { key: 'fees',          title: 'Comisiones y cuotas de Stripe',      hint: 'Lo que Stripe se queda de cada cobro y sus cuotas',        icon: Percent },
  { key: 'refunds',       title: 'Reembolsos y disputas',              hint: 'Dinero devuelto a clientes',                               icon: Undo2 },
  { key: 'payouts',       title: 'Transferencias a tu banco',          hint: 'Lo que Stripe te ha enviado a la cuenta bancaria',         icon: Landmark },
  { key: 'other',         title: 'Otros movimientos',                  hint: 'Ajustes y movimientos sin clasificar',                     icon: HelpCircle },
];

const money = (n: number, c: string) => formatCurrency(n, c);
const signed = (n: number, c: string) => `${n > 0 ? '+' : ''}${money(n, c)}`;

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="card p-4">
      <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">{label}</p>
      <p className={`text-xl font-bold mt-1 font-mono ${tone === 'bad' ? 'text-red-600' : tone === 'good' ? 'text-emerald-600' : 'text-gray-900'}`}>{value}</p>
      {sub && <p className="text-xs text-gray-400 mt-0.5">{sub}</p>}
    </div>
  );
}

function CategoryBlock({ cat, rows, currency, open, onToggle }: {
  cat: typeof CATEGORIES[number]; rows: Row[]; currency: string; open: boolean; onToggle: () => void;
}) {
  const total = rows.reduce((a, r) => a + r.amount, 0);
  const Icon = cat.icon;
  return (
    <div className="card overflow-hidden">
      <button type="button" onClick={onToggle} aria-expanded={open}
        className="w-full flex items-center gap-3 px-5 py-4 text-left hover:bg-gray-50 transition-colors">
        {open ? <ChevronDown size={16} className="text-gray-400 shrink-0"/> : <ChevronRight size={16} className="text-gray-400 shrink-0"/>}
        <span className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0" style={{ background: 'var(--primary-light)' }}>
          <Icon size={17} style={{ color: 'var(--primary)' }}/>
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-semibold text-gray-900">{cat.title}</span>
          <span className="block text-xs text-gray-400 truncate">{cat.hint}</span>
        </span>
        <span className="text-xs text-gray-400 shrink-0">{rows.length} {rows.length === 1 ? 'movimiento' : 'movimientos'}</span>
        <span className={`font-mono font-bold text-sm w-32 text-right shrink-0 ${total < 0 ? 'text-red-600' : 'text-gray-900'}`}>{signed(total, currency)}</span>
      </button>

      {open && (
        <div className="overflow-x-auto border-t border-gray-100">
          <table className="w-full min-w-[640px]">
            <thead>
              <tr className="text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                <th className="px-5 py-2.5">Fecha</th>
                <th className="px-3 py-2.5">Concepto</th>
                <th className="px-3 py-2.5 text-right">Cobrado al cliente</th>
                <th className="px-5 py-2.5 text-right">En tu cuenta ({currency})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {rows.map(r => (
                <tr key={r.id} className="hover:bg-gray-50 align-top">
                  <td className="px-5 py-3 text-xs text-gray-500 whitespace-nowrap">{formatDate(r.date)}</td>
                  <td className="px-3 py-3">
                    <p className="text-sm text-gray-900">{r.label}</p>
                    {r.detail && <p className="text-xs text-gray-400 mt-0.5">{r.detail}</p>}
                    {r.mismatch && (
                      <p className="inline-flex items-center gap-1 text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-md px-2 py-0.5 mt-1">
                        <AlertTriangle size={12}/> Cobrada en Stripe, pero en factuIGN sigue sin pagar.{' '}
                        <Link to="/invoices" className="underline font-semibold">Verificar en Facturas</Link>
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-sm text-gray-600 whitespace-nowrap">
                    {r.original_amount != null && r.original_currency ? money(r.original_amount, r.original_currency) : '—'}
                  </td>
                  <td className={`px-5 py-3 text-right font-mono text-sm font-semibold whitespace-nowrap ${r.amount < 0 ? 'text-red-600' : 'text-gray-900'}`}>
                    {signed(r.amount, r.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function PaymentsPage() {
  const qc = useQueryClient();
  const [year, setYear] = useState<string>('all');
  const [open, setOpen] = useState<Record<string, boolean>>({ invoices: true });

  const { data, isLoading, isError, error, isFetching } = useQuery<Ledger>({
    queryKey: ['payments-ledger'],
    queryFn: () => api.get('/payments/ledger').then(r => r.data),
    retry: false,
  });

  const years = useMemo(
    () => [...new Set((data?.rows ?? []).map(r => r.date.slice(0, 4)))].sort().reverse(),
    [data],
  );
  const rows = useMemo(
    () => (data?.rows ?? []).filter(r => year === 'all' || r.date.startsWith(year)),
    [data, year],
  );
  const incomplete = useMemo(
    () => (data?.incomplete ?? []).filter(r => year === 'all' || r.date.startsWith(year)),
    [data, year],
  );

  if (isLoading) {
    return <div className="p-6 flex items-center gap-2 text-sm text-gray-500"><Loader2 className="animate-spin" size={18}/> Leyendo los movimientos de Stripe…</div>;
  }

  if (isError || !data) {
    const msg = (error as any)?.response?.data?.message;
    return (
      <div className="p-6 space-y-4">
        <h1 className="text-xl font-bold text-gray-900">Pagos</h1>
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-800">
          <strong>No se ha podido leer Stripe.</strong> {typeof msg === 'string' ? msg : 'Revisa la clave en Ajustes → Integraciones y vuelve a intentarlo.'}
        </div>
      </div>
    );
  }

  const cur = data.account.currency;
  const sum = (keys: string[]) => rows.filter(r => keys.includes(r.category)).reduce((a, r) => a + r.amount, 0);
  const income = sum(['invoices', 'subscriptions', 'other_income']);
  const fees = sum(['fees']);
  const refunds = sum(['refunds']);
  const payouts = sum(['payouts']);
  const net = income + fees + refunds + sum(['other']);
  const feePct = income > 0 ? Math.abs(fees) / income * 100 : 0;
  const available = data.balance.available[0];
  const pending = data.balance.pending[0];
  const mismatches = rows.filter(r => r.mismatch).length;

  return (
    <div className="p-6 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Pagos</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Todos los movimientos de tu cuenta de Stripe{data.account.name ? ` (${data.account.name})` : ''}, por categorías. Importes en {cur}, la moneda de la cuenta.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select value={year} onChange={e => setYear(e.target.value)} className="input py-1.5 text-sm w-auto" aria-label="Periodo">
            <option value="all">Todo el historial</option>
            {years.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          <button onClick={() => qc.invalidateQueries({ queryKey: ['payments-ledger'] })} className="btn-ghost text-sm" disabled={isFetching}>
            <RefreshCw size={14} className={isFetching ? 'animate-spin' : ''}/> Actualizar
          </button>
        </div>
      </div>

      {mismatches > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-800 flex items-start gap-2">
          <AlertTriangle size={16} className="mt-0.5 shrink-0"/>
          <span>
            {mismatches === 1 ? 'Hay 1 factura cobrada' : `Hay ${mismatches} facturas cobradas`} en Stripe que factuIGN todavía no tiene como pagada{mismatches === 1 ? '' : 's'}.
            Ábrela en <Link to="/invoices" className="underline font-semibold">Facturas</Link> y pulsa el botón de verificar pago.
          </span>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Stat label="Cobrado" value={money(income, cur)} sub="Antes de comisiones"/>
        <Stat label="Comisiones Stripe" value={money(fees, cur)} sub={income > 0 ? `${feePct.toFixed(1)} % de lo cobrado` : undefined} tone="bad"/>
        <Stat label="Neto para ti" value={money(net, cur)} sub={refunds ? `Incluye ${money(refunds, cur)} de reembolsos` : 'Cobrado menos comisiones'} tone="good"/>
        <Stat label="Enviado a tu banco" value={money(Math.abs(payouts), cur)} sub="Transferencias de Stripe"/>
        <Stat label="Saldo en Stripe" value={available ? money(available.amount, available.currency) : '—'}
          sub={pending && pending.amount ? `${money(pending.amount, pending.currency)} en tránsito` : 'Disponible ahora'}/>
      </div>

      {data.truncated && (
        <p className="text-xs text-amber-700">Se muestran los 2.000 movimientos más recientes; los anteriores no entran en los totales.</p>
      )}

      {rows.length === 0 ? (
        <div className="card px-5 py-12 text-center text-sm text-gray-400">No hay movimientos en este periodo.</div>
      ) : (
        <div className="space-y-3">
          {CATEGORIES.map(cat => {
            const catRows = rows.filter(r => r.category === cat.key);
            if (!catRows.length) return null;
            return (
              <CategoryBlock key={cat.key} cat={cat} rows={catRows} currency={cur}
                open={!!open[cat.key]} onToggle={() => setOpen(o => ({ ...o, [cat.key]: !o[cat.key] }))}/>
            );
          })}
        </div>
      )}

      {incomplete.length > 0 && (
        <div className="card overflow-hidden">
          <button type="button" onClick={() => setOpen(o => ({ ...o, incomplete: !o.incomplete }))} aria-expanded={!!open.incomplete}
            className="w-full flex items-center gap-3 px-5 py-4 text-left hover:bg-gray-50 transition-colors">
            {open.incomplete ? <ChevronDown size={16} className="text-gray-400 shrink-0"/> : <ChevronRight size={16} className="text-gray-400 shrink-0"/>}
            <span className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-gray-100"><CircleDashed size={17} className="text-gray-500"/></span>
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-semibold text-gray-900">Intentos de pago sin completar</span>
              <span className="block text-xs text-gray-400">No se cobraron: el cliente no terminó el pago o se canceló. No cuentan en los totales.</span>
            </span>
            <span className="text-xs text-gray-400 shrink-0">{incomplete.length} {incomplete.length === 1 ? 'intento' : 'intentos'}</span>
          </button>
          {open.incomplete && (
            <div className="overflow-x-auto border-t border-gray-100">
              <table className="w-full min-w-[640px]">
                <thead>
                  <tr className="text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                    <th className="px-5 py-2.5">Fecha</th><th className="px-3 py-2.5">Concepto</th>
                    <th className="px-3 py-2.5">Estado</th><th className="px-5 py-2.5 text-right">Importe</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {incomplete.map(r => (
                    <tr key={r.id} className="hover:bg-gray-50 align-top">
                      <td className="px-5 py-3 text-xs text-gray-500 whitespace-nowrap">{formatDate(r.date)}</td>
                      <td className="px-3 py-3"><p className="text-sm text-gray-900">{r.label}</p>{r.detail && <p className="text-xs text-gray-400 mt-0.5">{r.detail}</p>}</td>
                      <td className="px-3 py-3 text-xs text-gray-500">{r.status}</td>
                      <td className="px-5 py-3 text-right font-mono text-sm text-gray-500 whitespace-nowrap">{money(r.amount, r.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

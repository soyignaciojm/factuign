import { useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm, useFieldArray } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { api } from '@/lib/api';
import { STATUS_LABELS } from '@/lib/utils';
import type { Invoice, Client } from '@/types';
import { Plus, X, Minus, Lock } from 'lucide-react';

const itemSchema = z.object({
  description: z.string().min(1),
  quantity:    z.coerce.number(),
  unit_price:  z.coerce.number(),   // permite negativos (facturas rectificativas)
  tax_rate:    z.coerce.number().min(0).max(100).optional(),
});
const schema = z.object({
  client_id:       z.string().uuid(),
  project_id:      z.string().uuid().optional().or(z.literal('')),
  type:            z.enum(['invoice', 'quote']),
  items:           z.array(itemSchema).min(1),
  tax_rate:        z.coerce.number().min(0).max(100).default(21),
  discount_amount: z.coerce.number().min(0).default(0),
  currency:        z.string().default('EUR'),
  notes:           z.string().optional(),
  terms:           z.string().optional(),
  due_date:        z.string().optional(),
  payment_plan:    z.enum(['full', 'split_50_50']).default('full'),
  // Datos fiscales (Veri*factu)
  invoice_kind:    z.string().optional(),
  operation_date:  z.string().optional(),
  zero_tax_reason: z.string().optional(),
});

/** Por qué una línea va sin IVA (lo pide el registro de la factura). */
const ZERO_TAX_OPTIONS: [string, string][] = [
  ['E1', 'Exenta (art. 20: sanidad, educación, seguros, alquiler de vivienda…)'],
  ['E2', 'Exenta (art. 21: exportación de bienes)'],
  ['E5', 'Exenta (art. 25: entrega de bienes a otro país de la UE)'],
  ['E6', 'Exenta por otra causa'],
  ['N2', 'No sujeta: servicio a un cliente de fuera de España'],
  ['N1', 'No sujeta por otra causa (arts. 7 y 14)'],
  ['S2', 'Inversión del sujeto pasivo'],
  ['E3', 'Exenta (art. 22)'], ['E4', 'Exenta (arts. 23 y 24)'],
];
/** Quita lo vacío antes de enviar: el servidor no admite cadenas vacías en estos campos. El tipo de una rectificativa (R1, R5) lo fija el servidor y no se envía. */
const clean = (d: any) => { const o = { ...d }; for (const k of ['invoice_kind', 'operation_date', 'zero_tax_reason']) if (!o[k]) delete o[k]; if (!['F1', 'F2'].includes(o.invoice_kind)) delete o.invoice_kind; return o; };
type FormData = z.infer<typeof schema>;

interface Props {
  invoice?: Invoice;
  defaultType: 'invoice' | 'quote';
  onClose: () => void;
}

export function InvoiceModal({ invoice, defaultType, onClose }: Props) {
  const qc = useQueryClient();

  const isReadonly = invoice ? invoice.status !== 'draft' : false;
  const isConverted = invoice?.status === 'converted';

  const { data: clients } = useQuery<Client[]>({
    queryKey: ['clients-all'],
    queryFn: () => api.get('/clients?limit=100').then(r => r.data?.data ?? []),
  });

  const { register, handleSubmit, control, watch, setValue, formState: { errors, isSubmitting } } = useForm<FormData>({
    resolver: zodResolver(schema) as any,
    defaultValues: invoice ? {
      client_id:       invoice.client_id,
      type:            invoice.type,
      items:           invoice.items as any,
      tax_rate:        invoice.tax_rate,
      discount_amount: invoice.discount_amount,
      currency:        invoice.currency,
      notes:           invoice.notes ?? '',
      terms:           invoice.terms ?? '',
      due_date:        invoice.due_date?.slice(0, 10) ?? '',
      payment_plan:    (invoice as any).payment_plan ?? 'full',
      invoice_kind:    (invoice as any).invoice_kind ?? 'F1',
      operation_date:  (invoice as any).operation_date ?? '',
      zero_tax_reason: (invoice as any).zero_tax_reason ?? '',
    } : {
      type:            defaultType,
      items:           [{ description: '', quantity: 1, unit_price: 0 }],
      tax_rate:        0,   // por defecto sin IVA; se activa con la casilla «Aplicar IVA»
      discount_amount: 0,
      currency:        'EUR',
      payment_plan:    'full',
      invoice_kind:    'F1',
    },
  });

  // Cuando las opciones del select cargan, forzar el client_id si viene de una rectificativa
  useEffect(() => {
    if (invoice?.client_id && clients && clients.length > 0) {
      setValue('client_id', invoice.client_id, { shouldValidate: false });
    }
  }, [clients, invoice?.client_id]);

  const { fields, append, remove } = useFieldArray({ control, name: 'items' });
  const items     = watch('items') ?? [];
  const taxRate   = Number(watch('tax_rate') ?? 0) || 0;
  const withTax   = taxRate > 0;
  // Tipo que se propone al activar el IVA: el de Ajustes → Empresa, o 21 si allí está a 0.
  const { data: company } = useQuery<{ tax_rate?: number; verifactu?: { enabled?: boolean } }>({ queryKey: ['company'], queryFn: () => api.get('/company').then(r => r.data), staleTime: 300_000 });
  const defaultRate = Number(company?.tax_rate) > 0 ? Number(company?.tax_rate) : 21;
  const toggleTax = (on: boolean) => {
    setValue('tax_rate', on ? defaultRate : 0, { shouldDirty: true });
    // El IVA por línea no se usa sin IVA: se vacía para que no aparezca en el documento.
    (watch('items') ?? []).forEach((_, i) => setValue(`items.${i}.tax_rate` as any, on ? defaultRate : 0));
  };
  const discount  = watch('discount_amount') ?? 0;
  const subtotal  = items.reduce((a, i) => a + (Number(i.quantity) || 0) * (Number(i.unit_price) || 0), 0);
  // Con Veri*factu (solo facturas): IVA de cada línea, descuento sobre la base, número al emitir.
  const vf = company?.verifactu?.enabled === true && defaultType === 'invoice';
  const isRect = String((invoice as any)?.invoice_kind ?? '').startsWith('R');
  const noNumber = !!invoice?.invoice_number?.startsWith('BORRADOR-');
  const lineRate = (i: any) => (i.tax_rate === undefined || i.tax_rate === null || (i.tax_rate as any) === '' ? taxRate : Number(i.tax_rate) || 0);
  const factor = subtotal > 0 ? (subtotal - Math.min(Math.max(0, Number(discount) || 0), subtotal)) / subtotal : 1;
  const byRate = new Map<number, number>();
  if (vf) for (const i of items) byRate.set(lineRate(i), (byRate.get(lineRate(i)) ?? 0) + (Number(i.quantity) || 0) * (Number(i.unit_price) || 0) * factor);
  const vfLines = [...byRate.entries()].sort((a, b) => b[0] - a[0]).map(([rate, base]) => ({ rate, base, amount: base * rate / 100 }));
  const hasZeroLine = vf && vfLines.some(l => l.rate === 0);
  const taxAmount = vf ? vfLines.reduce((a, l) => a + l.amount, 0) : subtotal * (taxRate / 100);
  const total     = vf ? vfLines.reduce((a, l) => a + l.base + l.amount, 0) : subtotal + taxAmount - Number(discount);
  const fmt = (n: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: watch('currency') || 'EUR' }).format(n);

  const typeLabel = defaultType === 'invoice' ? 'Factura' : 'Presupuesto';

  const save = useMutation({
    mutationFn: (raw: FormData) => { const data = clean(raw); return invoice
      ? api.put(`/invoices/${invoice.id}`, data)
      : api.post('/invoices', data); },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['invoices'] });
      qc.invalidateQueries({ queryKey: ['quotes'] });
      onClose();
    },
  });

  const emit = useMutation({
    mutationFn: async (raw: FormData) => {
      const data = clean(raw);
      // Guarda primero (si hay cambios) y luego cambia estado a sent
      if (invoice) {
        await api.put(`/invoices/${invoice.id}`, data);
        await api.put(`/invoices/${invoice.id}/status`, { status: 'sent' });
      } else {
        const res = await api.post('/invoices', data);
        await api.put(`/invoices/${res.data.id}/status`, { status: 'sent' });
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['invoices'] });
      qc.invalidateQueries({ queryKey: ['dashboard-stats'] });
      onClose();
    },
  });

  return (
    <div className="fixed inset-0 bg-black/50 flex items-start justify-center z-50 p-4 overflow-y-auto">
      <div className="card p-6 w-full max-w-3xl my-4">
        <div className="flex justify-between items-center mb-5">
          <h2 className="font-bold text-gray-900 text-lg">
            {invoice ? (noNumber ? `${isRect ? 'Factura rectificativa' : typeLabel} en borrador` : `${isRect ? 'Factura rectificativa' : typeLabel} ${invoice.invoice_number}`) : `${defaultType === 'quote' ? 'Nuevo' : 'Nueva'} ${typeLabel.toLowerCase()}`}
          </h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={20}/></button>
        </div>

        {/* Banner de solo lectura */}
        {isReadonly && (
          <div className={`flex items-center gap-2 px-4 py-3 rounded-xl text-sm mb-5 ${
            isConverted
              ? 'bg-purple-50 text-purple-700 border border-purple-100'
              : 'bg-amber-50 text-amber-700 border border-amber-100'
          }`}>
            <Lock size={14} className="shrink-0"/>
            {isConverted
              ? 'Este presupuesto fue convertido en factura y no puede modificarse.'
              : `Esta ${typeLabel.toLowerCase()} está en estado "${STATUS_LABELS[invoice!.status]}" y no puede modificarse.`
            }
          </div>
        )}

        <form onSubmit={handleSubmit(d => save.mutate(d))} className="space-y-5">
          {/* Cabecera */}
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="label">Tipo</label>
              <div className="input bg-gray-50 text-gray-600 select-none">
                {typeLabel}
                <input type="hidden" {...register('type')} />
              </div>
            </div>
            <div className="col-span-2">
              <label className="label">Cliente *</label>
              <select {...register('client_id')} className="input" disabled={isReadonly}>
                <option value="">Selecciona un cliente…</option>
                {(clients ?? []).map(c => <option key={c.id} value={c.id}>{c.name} {c.company ? `(${c.company})` : ''}</option>)}
              </select>
              {errors.client_id && <p className="text-red-500 text-xs mt-1">Selecciona un cliente</p>}
            </div>
            <div>
              <label className="label">Moneda</label>
              <select {...register('currency')} className="input" disabled={isReadonly || vf}>
                {(vf ? ['EUR'] : ['EUR','USD','GBP','MXN','COP','ARS']).map(c => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="label">IVA</label>
              <div className="flex items-center gap-3 h-[42px]">
                <label className="inline-flex items-center gap-2 text-sm text-gray-700 cursor-pointer select-none">
                  <input type="checkbox" checked={withTax} onChange={e => toggleTax(e.target.checked)} disabled={isReadonly}
                    className="w-4 h-4 accent-[var(--primary)]"/>
                  Aplicar IVA
                </label>
                {withTax ? (
                  <span className="inline-flex items-center gap-1">
                    <input {...register('tax_rate')} type="number" min="0" max="100" className="input py-1.5 text-sm text-right" style={{ width: 76 }}
                      disabled={isReadonly} aria-label="Porcentaje de IVA"/>
                    <span className="text-sm text-gray-500">%</span>
                  </span>
                ) : <span className="text-xs text-gray-400">Documento sin IVA</span>}
              </div>
            </div>
            <div>
              <label className="label">Fecha vencimiento</label>
              <input {...register('due_date')} type="date" className="input" disabled={isReadonly}/>
            </div>
            {vf && !isRect && (
              <div>
                <label className="label">Tipo de factura</label>
                <select {...register('invoice_kind')} className="input" disabled={isReadonly}>
                  <option value="F1">Completa</option>
                  <option value="F2">Simplificada (sin datos del cliente)</option>
                </select>
              </div>
            )}
            {vf && (
              <div>
                <label className="label">Fecha de la operación</label>
                <input {...register('operation_date')} type="date" className="input" disabled={isReadonly} title="Solo si no coincide con la fecha de emisión"/>
              </div>
            )}
            {hasZeroLine && (
              <div className={vf && !isRect ? '' : 'col-span-2'}>
                <label className="label">Motivo de las líneas sin IVA *</label>
                <select {...register('zero_tax_reason')} className="input" disabled={isReadonly}>
                  <option value="">Elige el motivo…</option>
                  {ZERO_TAX_OPTIONS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                </select>
              </div>
            )}
            {defaultType === 'invoice' && (
              <div className="col-span-3">
                <label className="label">Plan de pago</label>
                <select {...register('payment_plan')} className="input" disabled={isReadonly}>
                  <option value="full">Pago único (100%)</option>
                  <option value="split_50_50">50% a la firma + 50% a la entrega</option>
                </select>
                {watch('payment_plan') === 'split_50_50' && (
                  <p className="text-xs text-blue-600 mt-1 font-medium">
                    El cliente recibirá dos solicitudes de pago: {fmt(total / 2)} al inicio y {fmt(total / 2)} al finalizar.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Líneas */}
          <div>
            <div className="flex justify-between items-center mb-2">
              <label className="label mb-0">Líneas *</label>
              {!isReadonly && (
                <button type="button" onClick={() => append({ description: '', quantity: 1, unit_price: 0 })}
                  className="btn-ghost text-xs py-1 px-3">
                  <Plus size={13}/> Añadir línea
                </button>
              )}
            </div>
            <div className="space-y-2">
              {fields.map((field, idx) => {
                const qty   = Number(watch(`items.${idx}.quantity`) || 0);
                const price = Number(watch(`items.${idx}.unit_price`) || 0);
                return (
                  <div key={field.id} className="border border-gray-100 rounded-xl p-3 space-y-2">
                    <div className="flex gap-2 items-start">
                      <div className="flex-1">
                        <label className="text-xs font-semibold text-gray-400 mb-1 block">Descripción</label>
                        <textarea
                          {...register(`items.${idx}.description`)}
                          rows={4}
                          className="input py-1.5 text-sm resize-y w-full"
                          placeholder={"Descripción del servicio\n(usa Enter para saltos de línea)"}
                          style={{ minHeight: '80px', fontFamily: 'inherit' }}
                          disabled={isReadonly}
                        />
                      </div>
                      {!isReadonly && fields.length > 1 && (
                        <button type="button" onClick={() => remove(idx)} className="text-gray-300 hover:text-red-400 mt-5 shrink-0">
                          <Minus size={14}/>
                        </button>
                      )}
                    </div>
                    <div className={`grid gap-2 ${withTax ? 'grid-cols-4' : 'grid-cols-3'}`}>
                      <div>
                        <label className="text-xs font-semibold text-gray-400 mb-1 block">Cant.</label>
                        <input {...register(`items.${idx}.quantity`)} type="number" min="0" step="0.01" className="input py-1.5 text-sm text-right" disabled={isReadonly}/>
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-gray-400 mb-1 block">Precio unit.</label>
                        <input {...register(`items.${idx}.unit_price`)} type="number" min="0" step="0.01" className="input py-1.5 text-sm text-right" disabled={isReadonly}/>
                      </div>
                      {withTax && (
                        <div>
                          <label className="text-xs font-semibold text-gray-400 mb-1 block">IVA %</label>
                          <input {...register(`items.${idx}.tax_rate`)} type="number" min="0" max="100" className="input py-1.5 text-sm text-right" placeholder={String(taxRate)} disabled={isReadonly}/>
                        </div>
                      )}
                      <div>
                        <label className="text-xs font-semibold text-gray-400 mb-1 block">Subtotal</label>
                        <div className="input py-1.5 text-sm text-right font-mono font-semibold text-gray-700 bg-gray-50">
                          {fmt(qty * price)}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            {errors.items && <p className="text-red-500 text-xs mt-1">Añade al menos una línea con descripción</p>}
          </div>

          {/* Totales + notas */}
          <div className="grid grid-cols-2 gap-6">
            <div className="space-y-3">
              <div>
                <label className="label">Notas para el cliente</label>
                <textarea {...register('notes')} rows={3} className="input resize-none" placeholder="Notas adicionales, condiciones, etc." disabled={isReadonly}/>
              </div>
              <div>
                <label className="label">Términos y condiciones</label>
                <textarea {...register('terms')} rows={2} className="input resize-none" disabled={isReadonly}/>
              </div>
            </div>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between py-1 text-gray-600"><span>Subtotal</span><span className="font-mono">{fmt(subtotal)}</span></div>
              {vf ? null : withTax
                ? <div className="flex justify-between py-1 text-gray-600"><span>IVA ({taxRate}%)</span><span className="font-mono">{fmt(taxAmount)}</span></div>
                : <div className="flex justify-between py-1 text-gray-400"><span>IVA</span><span>No se aplica</span></div>}
              <div className="flex items-center justify-between py-1">
                <span className="text-gray-600">Descuento</span>
                {isReadonly ? (
                  <span className="font-mono text-gray-700">{fmt(Number(discount))}</span>
                ) : (
                  <input {...register('discount_amount')} type="number" min="0" step="0.01"
                    className="input py-1 text-sm text-right w-32 font-mono"/>
                )}
              </div>
              {vf && vfLines.map(l => (
                <div key={l.rate} className="flex justify-between py-1 text-gray-600">
                  <span>IVA {l.rate}% sobre {fmt(l.base)}</span><span className="font-mono">{fmt(l.amount)}</span>
                </div>
              ))}
              <div className="flex justify-between py-2 border-t border-gray-200 font-bold text-base">
                <span>Total</span>
                <span className="font-mono" style={{ color: 'var(--primary)' }}>{fmt(total)}</span>
              </div>
            </div>
          </div>

          {(save.isError || emit.isError) && (
            <p className="text-red-500 text-sm">
              {(emit.error as any)?.response?.data?.message
                ?? (save.error as any)?.response?.data?.message
                ?? 'Error al guardar. Inténtalo de nuevo.'}
            </p>
          )}
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={onClose} className="btn-ghost">
              {isReadonly ? 'Cerrar' : 'Cancelar'}
            </button>
            {!isReadonly && (
              <>
                <button type="submit" disabled={isSubmitting || save.isPending || emit.isPending} className="btn-ghost">
                  {save.isPending ? 'Guardando…' : invoice ? 'Guardar borrador' : `Crear borrador`}
                </button>
                <button
                  type="button"
                  disabled={isSubmitting || save.isPending || emit.isPending}
                  onClick={handleSubmit(d => {
                    if (vf && !confirm('Al emitir, la factura recibe su número definitivo y se registra para enviarla a la Agencia Tributaria.\n\nDespués no se podrá modificar ni borrar: solo rectificar o anular.\n\n¿Emitir ahora?')) return;
                    emit.mutate(d);
                  })}
                  className="btn-primary"
                >
                  {emit.isPending ? 'Emitiendo…' : defaultType === 'invoice' ? 'Emitir factura' : 'Emitir presupuesto'}
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

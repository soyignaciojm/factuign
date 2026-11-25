import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(amount: number, currency = 'EUR', locale = 'es-ES') {
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(amount);
}

export function formatDate(date: string | Date, locale = 'es-ES') {
  return new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(date));
}

export function formatDateTime(date: string | Date, locale = 'es-ES') {
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(date));
}

export function statusBadgeClass(status: string): string {
  const map: Record<string, string> = {
    paid: 'badge-paid', draft: 'badge-draft', sent: 'badge-pending',
    viewed: 'badge-pending', overdue: 'badge-overdue',
    cancelled: 'badge-cancelled', refunded: 'badge-cancelled',
    converted: 'badge-cancelled',
  };
  return map[status] ?? 'badge-draft';
}

export const STATUS_LABELS: Record<string, string> = {
  draft: 'Borrador', sent: 'Enviado', viewed: 'Visto',
  paid: 'Pagado', overdue: 'Vencido', cancelled: 'Cancelado',
  refunded: 'Reembolsado', partially_paid: 'Pago parcial',
  converted: 'Convertido', accepted: '✓ Aceptado',
  active: 'Activo', completed: 'Completado',
};

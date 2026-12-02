import { useQuery } from '@tanstack/react-query';
import { api } from './api';

export interface LicenseInfo {
  status: 'valid' | 'grace' | 'expired' | 'unconfigured';
  reason: 'trial_ended' | 'payment' | 'suspended' | 'invalid' | 'unconfigured' | null;
  kind: 'trial' | 'subscription' | null;
  plan: string | null;
  tenant: string | null;
  valid_until: string | null;
  days_left: number | null;
  delete_after: string | null;
  provider?: { name?: string; email?: string };
}

/** Estado de la licencia de esta instalación. Se vuelve a consultar cada 10 minutos. */
export function useLicense() {
  return useQuery<LicenseInfo>({
    queryKey: ['license-status'],
    queryFn: () => api.get('/license/status').then((r) => r.data),
    staleTime: 10 * 60 * 1000,
    refetchInterval: 10 * 60 * 1000,
    retry: false,
  });
}

export const longDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }) : '';

/** Abre la página de pago que prepara quien vende el programa. Devuelve un texto de error si no se puede. */
export async function openCheckout(): Promise<string | null> {
  try {
    const { data } = await api.get('/license/checkout');
    if (data?.url) { window.location.href = data.url; return null; }
    return 'No se ha podido preparar el pago.';
  } catch (err: any) {
    if (err?.response?.status === 403) return 'Solo el administrador de la cuenta puede contratar.';
    return err?.response?.data?.message || 'No se ha podido preparar el pago. Inténtalo de nuevo en unos minutos.';
  }
}

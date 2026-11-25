import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { Tenant } from '@/types';

/**
 * Aplica los colores corporativos del tenant como CSS variables globales.
 * Se ejecuta una sola vez al cargar la app autenticada.
 * Todo el CSS usa var(--primary), var(--secondary), etc.
 */


function adjustBrightness(hex: string, factor: number): string {
  const m = hex.replace('#', '').match(/.{2}/g);
  if (!m) return hex;
  const [r, g, b] = m.map(x => Math.min(255, Math.max(0, Math.round(parseInt(x, 16) * factor))));
  return `#${[r, g, b].map(v => v.toString(16).padStart(2, '0')).join('')}`;
}

function colorMix(hex: string, opacity: number): string {
  const m = hex.replace('#', '').match(/.{2}/g);
  if (!m) return hex;
  const [r, g, b] = m.map(x => parseInt(x, 16));
  return `rgba(${r},${g},${b},${opacity})`;
}

export function applyTheme(primary: string, secondary: string) {
  const root = document.documentElement;
  root.style.setProperty('--primary',       primary);
  root.style.setProperty('--primary-dark',  adjustBrightness(primary, 0.82));
  root.style.setProperty('--primary-light', colorMix(primary, 0.12));
  root.style.setProperty('--secondary',     secondary);
  root.style.setProperty('--sidebar-from',  adjustBrightness(secondary, 0.55));
  root.style.setProperty('--sidebar-to',    adjustBrightness(secondary, 0.75));
}

export default function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { data: tenant } = useQuery<Tenant>({
    queryKey: ['tenant-config'],
    queryFn: () => api.get('/company').then(r => r.data),
    staleTime: Infinity,   // solo carga una vez por sesión
    retry: false,
  });

  useEffect(() => {
    if (tenant?.primary_color && tenant?.secondary_color) {
      applyTheme(tenant.primary_color, tenant.secondary_color);
    }
  }, [tenant?.primary_color, tenant?.secondary_color]);

  return <>{children}</>;
}

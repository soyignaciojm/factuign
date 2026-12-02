import { useState } from 'react';
import { CalendarX, CreditCard, ShieldAlert, Loader2, LogOut } from 'lucide-react';
import { useLicense, longDate, openCheckout } from '@/lib/license';
import { supabase } from '@/lib/supabase';

/** Pantalla que sustituye a la aplicación cuando la licencia no está en vigor. */
export default function LicenseBlockedPage() {
  const { data } = useLicense();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reason = data?.reason ?? 'suspended';
  const trialEnded = reason === 'trial_ended';
  const canPay = trialEnded || reason === 'payment';
  const Icon = trialEnded ? CalendarX : reason === 'payment' ? CreditCard : ShieldAlert;

  const title = trialEnded ? 'Tu prueba ha terminado'
    : reason === 'payment' ? 'Pago pendiente'
    : 'Acceso suspendido';

  const pay = async () => {
    setBusy(true); setError(null);
    const msg = await openCheckout();
    if (msg) { setError(msg); setBusy(false); }
  };

  const provider = data?.provider;

  return (
    <div className="license-blocked">
      <div className="license-blocked-card">
        <div className="license-blocked-icon"><Icon className="w-7 h-7" aria-hidden /></div>
        <h1>{title}</h1>

        {trialEnded && (
          <>
            <p>
              El periodo de prueba terminó el <strong>{longDate(data?.valid_until)}</strong>.
              Contrata ahora para seguir donde lo dejaste.
            </p>
            <p className="license-blocked-warning">
              Si no contratas, el <strong>{longDate(data?.delete_after)}</strong> se borrarán todos tus datos
              (clientes, facturas, conversaciones y archivos) y no se podrán recuperar.
            </p>
          </>
        )}
        {reason === 'payment' && (
          <p>
            No hemos podido cobrar la última cuota y el acceso queda en pausa.
            Tus datos se conservan: en cuanto se regularice el pago vuelves a entrar con todo como estaba.
          </p>
        )}
        {!trialEnded && reason !== 'payment' && (
          <p>
            El acceso a esta cuenta está suspendido. Tus datos se conservan.
            Escríbenos y lo revisamos contigo.
          </p>
        )}

        {error && <p className="license-blocked-error">{error}</p>}

        {canPay && (
          <button type="button" onClick={pay} disabled={busy} className="btn-primary license-blocked-btn">
            {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />}
            {trialEnded ? 'Contratar' : 'Actualizar pago'}
          </button>
        )}

        {provider?.email && (
          <p className="license-blocked-help">
            ¿Necesitas ayuda? Escribe a{' '}
            <a href={`mailto:${provider.email}`}>{provider.email}</a>
            {provider.name ? ` (${provider.name})` : ''}
          </p>
        )}

        <button type="button" className="license-blocked-out"
          onClick={() => supabase.auth.signOut().then(() => { window.location.href = '/login'; })}>
          <LogOut className="w-3.5 h-3.5" aria-hidden /> Cerrar sesión
        </button>
      </div>
    </div>
  );
}

import { useState } from 'react';
import { Clock, AlertTriangle, Loader2 } from 'lucide-react';
import { useLicense, longDate, openCheckout } from '@/lib/license';

/** Aviso fijo durante la prueba: días que quedan y qué pasa con los datos al terminar. */
export default function TrialBanner() {
  const { data } = useLicense();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!data) return null;
  const trial = data.kind === 'trial' && data.status === 'valid';
  const grace = data.status === 'grace';
  if (!trial && !grace) return null;

  const days = data.days_left ?? 0;
  const urgent = grace || days <= 3;
  const Icon = urgent ? AlertTriangle : Clock;

  const text = grace
    ? 'No hemos podido cobrar la última cuota. Actualiza el pago para no perder el acceso.'
    : days <= 1
      ? `Tu prueba termina ${days === 0 ? 'hoy' : 'mañana'}. Si no contratas, el ${longDate(data.delete_after)} se borrarán todos tus datos y no se podrán recuperar.`
      : urgent
        ? `Te quedan ${days} días de prueba. Si no contratas, el ${longDate(data.delete_after)} se borrarán todos tus datos y no se podrán recuperar.`
        : `Te quedan ${days} días de prueba gratuita. Termina el ${longDate(data.valid_until)}.`;

  const pay = async () => {
    setBusy(true); setError(null);
    const msg = await openCheckout();
    if (msg) { setError(msg); setBusy(false); }
  };

  return (
    <div className={`trial-banner ${urgent ? 'trial-banner-urgent' : ''}`} role="status">
      <Icon className="w-4 h-4 shrink-0" aria-hidden />
      <p className="flex-1 min-w-0">{error ?? text}</p>
      <button type="button" onClick={pay} disabled={busy} className="trial-banner-btn">
        {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />}
        {grace ? 'Actualizar pago' : 'Contratar'}
      </button>
    </div>
  );
}

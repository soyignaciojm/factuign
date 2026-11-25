import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export default function LicenseBlockedPage() {
  const { data } = useQuery({
    queryKey: ['license-status'],
    queryFn: () => api.get('/license/status').then(r => r.data).catch(() => null),
    retry: false,
  });

  return (
    <div className="min-h-screen flex items-center justify-center p-6"
      style={{ background: 'linear-gradient(135deg, var(--sidebar-from), var(--sidebar-to))' }}>
      <div style={{
        background: 'white', borderRadius: '1.5rem', padding: '3rem',
        maxWidth: 480, width: '100%', textAlign: 'center',
        boxShadow: '0 25px 60px rgba(0,0,0,0.3)'
      }}>
        <div style={{
          width: 64, height: 64, borderRadius: '50%',
          background: 'var(--primary-light)', margin: '0 auto 1.5rem',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 28
        }}>⚠️</div>

        <h1 style={{ fontSize: '1.5rem', fontWeight: 800, color: '#111827', marginBottom: '0.75rem' }}>
          Suscripción vencida
        </h1>
        <p style={{ color: '#6b7280', lineHeight: 1.6, marginBottom: '2rem', fontSize: '0.9rem' }}>
          El acceso a <strong>factuIGN</strong> está temporalmente suspendido porque
          la suscripción no se ha renovado. Tus datos están seguros y no se han eliminado.
        </p>

        {data?.valid_until && (
          <p style={{
            fontSize: '0.8rem', color: '#9ca3af',
            background: '#f9fafb', padding: '0.75rem 1rem', borderRadius: '0.75rem',
            marginBottom: '1.5rem'
          }}>
            Licencia expiró: {new Date(data.valid_until).toLocaleDateString('es-ES', {
              day: '2-digit', month: 'long', year: 'numeric'
            })}
          </p>
        )}

        <a href="https://factuign.com/renovar" target="_blank" rel="noreferrer"
          className="btn-primary"
          style={{ display: 'inline-flex', justifyContent: 'center', width: '100%', padding: '0.875rem' }}>
          Renovar suscripción
        </a>
        <p style={{ marginTop: '1.5rem', fontSize: '0.8rem', color: '#9ca3af' }}>
          ¿Necesitas ayuda?{' '}
          <a href="mailto:soy@ignaciojm.com" style={{ color: 'var(--primary)' }}>soy@ignaciojm.com</a>
        </p>
      </div>
    </div>
  );
}

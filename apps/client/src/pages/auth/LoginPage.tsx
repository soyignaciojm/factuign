import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { supabase } from '@/lib/supabase';
import { api } from '@/lib/api';

const schema = z.object({
  email:    z.string().email('Introduce un email válido'),
  password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres'),
});
type FormData = z.infer<typeof schema>;

const forgotSchema = z.object({ email: z.string().email('Introduce un email válido') });
type ForgotFormData = z.infer<typeof forgotSchema>;

// Traducción de errores de Supabase al español
function translateError(msg: string): string {
  if (!msg) return 'Error desconocido. Inténtalo de nuevo.';
  const lower = msg.toLowerCase();
  if (lower.includes('invalid login') || lower.includes('invalid credentials') || lower.includes('email not confirmed'))
    return 'Email o contraseña incorrectos.';
  if (lower.includes('failed to fetch') || lower.includes('network') || lower.includes('fetch'))
    return 'Error de conexión. Verifica tu conexión a internet.';
  if (lower.includes('too many requests') || lower.includes('rate limit'))
    return 'Demasiados intentos. Espera unos minutos y vuelve a intentarlo.';
  if (lower.includes('user not found') || lower.includes('no user'))
    return 'No existe ninguna cuenta con ese email.';
  if (lower.includes('password'))
    return 'Contraseña incorrecta.';
  return 'Error al iniciar sesión. Inténtalo de nuevo.';
}

export default function LoginPage() {
  const navigate = useNavigate();
  const [apiError, setApiError] = useState('');
  const [mode, setMode] = useState<'login' | 'forgot'>('login');
  const [forgotSent, setForgotSent] = useState(false);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<FormData>({
    resolver: zodResolver(schema) as any,
  });
  const forgotForm = useForm<ForgotFormData>({ resolver: zodResolver(forgotSchema) as any });

  const onSubmit = async (data: FormData) => {
    setApiError('');
    try {
      const { error } = await supabase.auth.signInWithPassword(data);
      if (error) { setApiError(translateError(error.message)); return; }
      navigate('/');
    } catch (e: any) {
      setApiError(translateError(e?.message ?? ''));
    }
  };

  const onForgotSubmit = async (data: ForgotFormData) => {
    setApiError('');
    try {
      await api.post('/auth/forgot-password', { email: data.email });
      setForgotSent(true);
    } catch (e: any) {
      setApiError('Error al enviar el enlace. Inténtalo de nuevo.');
    }
  };

  return (
    <div className="min-h-screen flex" style={{ fontFamily: 'inherit' }}>
      {/* Panel izquierdo */}
      <div className="hidden lg:flex w-96 flex-col justify-between p-10"
        style={{ background: 'linear-gradient(180deg, var(--sidebar-from) 0%, var(--sidebar-to) 100%)' }}>
        <div>
          <div className="w-10 h-10 rounded-xl flex items-center justify-center mb-3"
            style={{ background: 'var(--primary)' }}>
            <span className="text-white font-bold text-lg">F</span>
          </div>
          <p className="text-white font-bold text-xl">factuIGN</p>
          <p className="text-white/40 text-xs uppercase tracking-widest mt-1">Sistema de Facturación</p>
        </div>
        <div className="space-y-4">
          {[
            'Facturas y presupuestos profesionales',
            'Integración con Stripe y WhatsApp',
            'Dashboard con métricas en tiempo real',
          ].map(t => (
            <div key={t} className="flex items-center gap-3">
              <div className="w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0"
                style={{ background: 'color-mix(in srgb, var(--primary) 20%, transparent)',
                         border: '1px solid color-mix(in srgb, var(--primary) 40%, transparent)' }}>
                <div className="w-2 h-2 rounded-full" style={{ background: 'var(--primary)' }} />
              </div>
              <p className="text-white/60 text-sm">{t}</p>
            </div>
          ))}
        </div>
        <p className="text-white/20 text-xs">© {new Date().getFullYear()} factuIGN</p>
      </div>

      {/* Panel derecho — formulario */}
      <div className="flex-1 flex items-center justify-center p-8 bg-gray-50">
        <div className="w-full max-w-sm">
          {mode === 'login' ? (
            <>
              <h1 className="text-2xl font-bold text-gray-900 mb-1">Acceder al panel</h1>
              <p className="text-gray-500 text-sm mb-8">Introduce tus credenciales para continuar</p>

              <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
                <div>
                  <label className="label">Email</label>
                  <input {...register('email')} type="email" className="input"
                    placeholder="tu@empresa.com" autoFocus />
                  {errors.email && <p className="text-red-500 text-xs mt-1">{errors.email.message}</p>}
                </div>
                <div>
                  <label className="label">Contraseña</label>
                  <input {...register('password')} type="password" className="input" placeholder="••••••••" />
                  {errors.password && <p className="text-red-500 text-xs mt-1">{errors.password.message}</p>}
                </div>
                {apiError && (
                  <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2.5 text-sm text-red-600">
                    {apiError}
                  </div>
                )}
                <button type="submit" disabled={isSubmitting}
                  className="btn-primary w-full justify-center py-3">
                  {isSubmitting
                    ? <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    : 'Entrar al panel'}
                </button>
                <button type="button"
                  onClick={() => { setMode('forgot'); setApiError(''); setForgotSent(false); }}
                  className="w-full text-center text-sm text-gray-500 hover:text-gray-700 mt-1">
                  ¿Has olvidado tu contraseña?
                </button>
              </form>
            </>
          ) : (
            <>
              <h1 className="text-2xl font-bold text-gray-900 mb-1">Recuperar contraseña</h1>
              <p className="text-gray-500 text-sm mb-8">Te enviaremos un enlace a tu email para crear una nueva contraseña</p>

              {forgotSent ? (
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2.5 text-sm text-emerald-700">
                  Si existe una cuenta con ese email, recibirás un enlace para restablecer tu contraseña en unos minutos.
                </div>
              ) : (
                <form onSubmit={forgotForm.handleSubmit(onForgotSubmit)} className="space-y-4">
                  <div>
                    <label className="label">Email</label>
                    <input {...forgotForm.register('email')} type="email" className="input"
                      placeholder="tu@empresa.com" autoFocus />
                    {forgotForm.formState.errors.email && (
                      <p className="text-red-500 text-xs mt-1">{forgotForm.formState.errors.email.message}</p>
                    )}
                  </div>
                  {apiError && (
                    <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2.5 text-sm text-red-600">
                      {apiError}
                    </div>
                  )}
                  <button type="submit" disabled={forgotForm.formState.isSubmitting}
                    className="btn-primary w-full justify-center py-3">
                    {forgotForm.formState.isSubmitting
                      ? <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      : 'Enviar enlace de recuperación'}
                  </button>
                </form>
              )}
              <button type="button"
                onClick={() => { setMode('login'); setApiError(''); }}
                className="w-full text-center text-sm text-gray-500 hover:text-gray-700 mt-4">
                ← Volver a iniciar sesión
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

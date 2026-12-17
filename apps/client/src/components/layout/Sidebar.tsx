import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { Tenant } from '@/types';
import { useInstall } from '@/lib/install';
import {
  LayoutDashboard, Users, FolderOpen,
  FileText, ClipboardList, CreditCard, Settings, LogOut, Download, Sparkles, MessageSquare, Mail, KeyRound, Coins, Radar,
} from 'lucide-react';

const NAV = [
  { to: '/',               icon: LayoutDashboard, label: 'Dashboard'    },
  { to: '/clients',        icon: Users,           label: 'Clientes'     },
  { to: '/projects',       icon: FolderOpen,      label: 'Proyectos'    },
  { to: '/invoices',       icon: FileText,        label: 'Facturas'     },
  { to: '/quotes',         icon: ClipboardList,   label: 'Presupuestos' },
  { to: '/quotes/reports', icon: Sparkles,        label: 'Informes de reunión'  },
  { to: '/whatsapp',       icon: MessageSquare,   label: 'Chats'        },
  { to: '/emails',         icon: Mail,            label: 'Correos'      },
  { to: '/payments',       icon: CreditCard,      label: 'Pagos'        },
  { to: '/licencias',      icon: KeyRound,        label: 'Licencias'    },
];

export default function Sidebar() {
  const { pathname } = useLocation();
  const { user, signOut } = useAuth();
  const { way, install } = useInstall();
  const navigate = useNavigate();

  const { data: tenant } = useQuery<Tenant>({
    queryKey: ['tenant-config'],
    queryFn: () => api.get('/company').then(r => r.data),
    staleTime: Infinity,
    retry: false,
  });

  // «Costes» solo existe para el administrador: a los demás el servidor les responde 403 y la entrada no sale.
  const { data: costs } = useQuery<{ ok: boolean }>({
    queryKey: ['costs-access'], queryFn: () => api.get('/costs/access').then(r => r.data), staleTime: Infinity, retry: false,
  });
  // «Prospección»: solo administrador y solo en la instalación donde está encendida.
  const { data: prospecting } = useQuery<{ ok: boolean; enabled: boolean }>({
    queryKey: ['prospecting-access'], queryFn: () => api.get('/prospecting/access').then(r => r.data), staleTime: Infinity, retry: false,
  });
  const nav = [
    ...NAV,
    ...(prospecting?.ok && prospecting.enabled ? [{ to: '/prospeccion', icon: Radar, label: 'Prospección' }] : []),
    ...(costs?.ok ? [{ to: '/costes', icon: Coins, label: 'Costes' }] : []),
  ];

  const handleSignOut = async () => { await signOut(); navigate('/login'); };
  // Activa solo la entrada cuya ruta encaja mejor: «/quotes/reports» ilumina «Informes de reunión», no también «Presupuestos».
  const matches = (to: string) => to === '/' ? pathname === '/' : (pathname === to || pathname.startsWith(to + '/'));
  const best = [...nav.map(n => n.to), '/settings'].filter(matches).sort((a, b) => b.length - a.length)[0];
  // «/quotes/report» (un informe abierto) pertenece a «Informes de reunión».
  const current = pathname === '/quotes/report' || pathname.startsWith('/quotes/report/') ? '/quotes/reports' : best;
  const isActive = (to: string) => to === current;

  // Logo: usa logo_url del tenant si existe, si no muestra las iniciales del nombre
  const logoInitial = (tenant?.name ?? 'F').charAt(0).toUpperCase();

  return (
    <aside className="sidebar w-[220px] flex-shrink-0 flex flex-col h-screen">

      {/* Logo del tenant */}
      <div className="px-4 py-5 border-b border-white/10">
        <div className="flex items-center gap-2.5">
          {tenant?.logo_url ? (
            <img src={tenant.logo_url} alt={tenant.name}
              className="w-8 h-8 rounded-lg object-contain bg-white/10 p-0.5" />
          ) : (
            <div className="w-8 h-8 rounded-lg flex items-center justify-center text-white font-bold text-sm"
              style={{ background: 'var(--primary)' }}>
              {logoInitial}
            </div>
          )}
          <div>
            <p className="text-white font-bold text-sm leading-none truncate max-w-[140px]">
              {tenant?.name ?? 'factuIGN'}
            </p>
            <p className="text-white/30 text-[10px] uppercase tracking-widest mt-0.5">Facturación</p>
          </div>
        </div>
      </div>

      {/* Navegación */}
      <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto">
        {nav.map(({ to, icon: Icon, label }) => (
          <Link key={to} to={to}
            className={isActive(to) ? 'sidebar-link-active' : 'sidebar-link'}>
            <Icon size={17} />
            <span>{label}</span>
          </Link>
        ))}
      </nav>

      {/* Footer */}
      <div className="p-3 border-t border-white/10 space-y-0.5">
        <Link to="/settings"
          className={isActive('/settings') ? 'sidebar-link-active' : 'sidebar-link'}>
          <Settings size={17} />
          <span>Configuración</span>
        </Link>
        {way === 'button' && (
          <button type="button" onClick={() => install()} className="sidebar-link w-full text-left border-none bg-transparent cursor-pointer">
            <Download size={17} />
            <span>Instalar aplicación</span>
          </button>
        )}
        <div className="flex items-center gap-2.5 px-3 py-2 mt-1">
          <div className="w-7 h-7 rounded-full flex items-center justify-center
                          text-white text-xs font-bold flex-shrink-0"
            style={{ background: 'color-mix(in srgb, var(--primary) 25%, transparent)',
                     border: '1px solid color-mix(in srgb, var(--primary) 50%, transparent)' }}>
            {user?.email?.charAt(0).toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-white/80 text-xs font-medium truncate">{user?.email}</p>
            <p className="text-white/30 text-[10px] capitalize">{user?.user_metadata?.role}</p>
          </div>
          <button onClick={handleSignOut}
            className="text-white/30 hover:text-red-400 transition-colors cursor-pointer border-none bg-transparent">
            <LogOut size={15} />
          </button>
        </div>
      </div>
    </aside>
  );
}

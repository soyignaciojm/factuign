import { Link } from 'react-router-dom';

interface Props {
  company: any;
  clientId?: string;
  children: React.ReactNode;
}

export function PortalLayout({ company, clientId, children }: Props) {
  const primary = company?.primary_color ?? '#7c3aed';

  return (
    <div className="portal-shell min-h-screen" style={{ ['--primary' as any]: primary }}>
      <header className="portal-bar border-b sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-6 py-3 flex items-center gap-4">
          {clientId ? (
            <Link to={`/portal/c/${clientId}`} className="flex items-center gap-3 hover:opacity-80 transition-opacity">
              {company?.logo_url
                ? <img src={company.logo_url} alt={company.name} className="h-9 object-contain max-w-[160px]" />
                : <span className="font-bold text-gray-800 text-lg">{company?.name}</span>
              }
            </Link>
          ) : (
            <div className="flex items-center gap-3">
              {company?.logo_url
                ? <img src={company.logo_url} alt={company.name} className="h-9 object-contain max-w-[160px]" />
                : <span className="font-bold text-gray-800 text-lg">{company?.name}</span>
              }
            </div>
          )}
          <div className="ml-auto flex items-center gap-3">
            {clientId && (
              <Link to={`/portal/c/${clientId}`}
                className="text-xs font-medium px-3 py-1.5 rounded-lg border transition-colors hover:bg-gray-50"
                style={{ borderColor: primary, color: primary }}>
                Mis facturas
              </Link>
            )}
            <span className="text-xs text-gray-400 hidden sm:block">Portal del cliente</span>
          </div>
        </div>
      </header>
      <main>{children}</main>
      <footer className="portal-bar border-t mt-12 py-6 text-center text-xs text-gray-500">
        {company?.footer_text ?? `© ${new Date().getFullYear()} ${company?.name ?? ''}`}
      </footer>
    </div>
  );
}

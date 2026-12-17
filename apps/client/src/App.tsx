import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import AppLayout from '@/components/layout/AppLayout';
import PrivateRoute from '@/components/layout/PrivateRoute';
import ThemeProvider from '@/components/layout/ThemeProvider';
import LicenseBlockedPage from '@/pages/license/LicenseBlockedPage';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import LoginPage from '@/pages/auth/LoginPage';
import ResetPasswordPage from '@/pages/auth/ResetPasswordPage';
import DashboardPage from '@/pages/dashboard/DashboardPage';
import ClientsPage from '@/pages/clients/ClientsPage';
import ClientDetailPage from '@/pages/clients/ClientDetailPage';
import ProjectsPage from '@/pages/projects/ProjectsPage';
import ProjectDetailPage from '@/pages/projects/ProjectDetailPage';
import InvoicesPage from '@/pages/invoices/InvoicesPage';
import QuotesPage from '@/pages/invoices/QuotesPage';
import ReportPage from '@/pages/quotes/ReportPage';
import ReportsListPage from '@/pages/quotes/ReportsListPage';
import WhatsAppPage from '@/pages/whatsapp/WhatsAppPage';
import WaCampaignsPage from '@/pages/whatsapp/CampaignsPage';
import EmailsPage from '@/pages/emails/EmailsPage';
import PaymentsPage from '@/pages/payments/PaymentsPage';
import SettingsPage from '@/pages/settings/SettingsPage';
import SaasPage from '@/pages/saas/SaasPage';
import CostsPage from '@/pages/costs/CostsPage';
import ProspectingPage from '@/pages/prospecting/ProspectingPage';
import PortalInvoicePage from '@/pages/portal/PortalInvoicePage';
import PortalClientPage from '@/pages/portal/PortalClientPage';
import PortalQuotePage from '@/pages/portal/PortalQuotePage';

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
});


function LicenseCheck({ children }: { children: React.ReactNode }) {
  const { data } = useQuery({
    queryKey: ['license-status'],
    queryFn: () => api.get('/license/status').then(r => r.data).catch(() => ({ status: 'unconfigured' })),
    staleTime: 60 * 60 * 1000, // re-check hourly
    retry: false,
  });
  if (data?.status === 'expired') return <LicenseBlockedPage />;
  return <>{children}</>;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/portal/i/:invoiceId" element={<PortalInvoicePage />} />
          <Route path="/portal/c/:clientId" element={<PortalClientPage />} />
          <Route path="/portal/c/:clientId/invoice/:invoiceId" element={<PortalInvoicePage />} />
          <Route path="/portal/c/:clientId/quote/:quoteId" element={<PortalQuotePage />} />
          <Route path="/" element={
            <PrivateRoute>
              {/* ThemeProvider está dentro de PrivateRoute → solo carga cuando hay sesión */}
              <ThemeProvider>
                <LicenseCheck>
                <AppLayout />
                </LicenseCheck>
              </ThemeProvider>
            </PrivateRoute>
          }>
            <Route index element={<DashboardPage />} />
            <Route path="clients"     element={<ClientsPage />} />
            <Route path="clients/:id" element={<ClientDetailPage />} />
            <Route path="projects"    element={<ProjectsPage />} />
            <Route path="projects/:id" element={<ProjectDetailPage />} />
            <Route path="invoices/*" element={<InvoicesPage />} />
            <Route path="quotes"      element={<QuotesPage />} />
            <Route path="quotes/reports"    element={<ReportsListPage />} />
            <Route path="quotes/report"     element={<ReportPage />} />
            <Route path="quotes/report/:id" element={<ReportPage />} />
            <Route path="whatsapp"   element={<WhatsAppPage />} />
            <Route path="whatsapp/campanas" element={<WaCampaignsPage />} />
            <Route path="emails"     element={<EmailsPage />} />
            <Route path="payments/*" element={<PaymentsPage />} />
            <Route path="licencias"  element={<SaasPage />} />
            <Route path="costes"     element={<CostsPage />} />
            <Route path="prospeccion" element={<ProspectingPage />} />
            <Route path="settings/*" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
      <ReactQueryDevtools initialIsOpen={false} />
    </QueryClientProvider>
  );
}

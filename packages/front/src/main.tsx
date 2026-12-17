import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PermissionFlag } from '@realvilla/shared';
import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ApiError } from './api';
import { SessionProvider, useSession } from './auth';
import { I18nProvider } from './i18n';
import { ForgotPasswordPage, InvitePage, LoginPage, ResetPasswordPage } from './pages/Auth';
import { ContactDetailPage } from './pages/contacts/Detail';
import { ContactsPage } from './pages/contacts/List';
import { DealDetailPage } from './pages/deals/Detail';
import { DealsPage } from './pages/deals/List';
import { DocumentsPage } from './pages/documents/List';
import { DashboardPage } from './pages/reports/Dashboard';
import { LeadsInboxPage } from './pages/leads/Inbox';
import { MarketingPage } from './pages/marketing/MarketingPage';
import { PropertyDetailPage } from './pages/properties/Detail';
import { PropertiesPage } from './pages/properties/List';
import { AgencyPage } from './pages/settings/Agency';
import { AuditPage } from './pages/settings/Audit';
import { CommissionsPage } from './pages/settings/Commissions';
import { ListsPage, PipelinesPage, TagsPage } from './pages/settings/Customize';
import { FieldsPage } from './pages/settings/Fields';
import { ImportPage } from './pages/settings/Import';
import { SettingsLayout } from './pages/settings/Layout';
import { ProfilePage } from './pages/settings/Profile';
import { RolesPage } from './pages/settings/Roles';
import { UsersPage } from './pages/settings/Users';
import { WebsitePage } from './pages/settings/Website';
import { HomePage, Shell } from './pages/Shell';
import { AutomationsPage } from './pages/settings/Automations';
import { IntegrationsPage } from './pages/settings/Integrations';
import { DocumentTemplatesPage } from './pages/settings/DocumentTemplates';
import { CalendarPage } from './pages/work/Calendar';
import { TasksPage } from './pages/work/Tasks';
import './styles.css';
import { Loading, Logo, ToastProvider } from './ui';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: (count, e) => !(e instanceof ApiError && e.status < 500) && count < 2,
    },
    mutations: {
      onError: (e) => {
        // An expired session sends the user back to sign in.
        if (e instanceof ApiError && e.status === 401) queryClient.invalidateQueries({ queryKey: ['me'] });
      },
    },
  },
});

function RequireAuth({ children }: { children: ReactNode }) {
  const { me, loading } = useSession();
  const location = useLocation();
  if (loading) return <div className="center-screen"><Logo height={22} /></div>;
  if (!me) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

function RequireFlag({ flag, children }: { flag: PermissionFlag; children: ReactNode }) {
  const s = useSession();
  return s.flag(flag) ? <>{children}</> : <Navigate to="/settings/profile" replace />;
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { me, loading } = useSession();
  if (loading) return <Loading />;
  return me ? <Navigate to="/" replace /> : <>{children}</>;
}

function App() {
  return (
    <Routes>
      <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/invite" element={<InvitePage />} />
      <Route element={<RequireAuth><Shell /></RequireAuth>}>
        <Route index element={<HomePage />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="properties" element={<PropertiesPage />} />
        <Route path="properties/:id" element={<PropertyDetailPage />} />
        <Route path="buyers" element={<ContactsPage key="buyer" object="buyer" />} />
        <Route path="buyers/:id" element={<ContactDetailPage key="buyer" object="buyer" />} />
        <Route path="owners" element={<ContactsPage key="owner" object="owner" />} />
        <Route path="owners/:id" element={<ContactDetailPage key="owner" object="owner" />} />
        <Route path="leads" element={<LeadsInboxPage />} />
        <Route path="deals" element={<DealsPage />} />
        <Route path="deals/:id" element={<DealDetailPage />} />
        <Route path="documents" element={<DocumentsPage />} />
        <Route path="marketing" element={<MarketingPage />} />
        <Route path="calendar" element={<CalendarPage />} />
        <Route path="tasks" element={<TasksPage />} />
        <Route path="settings" element={<SettingsLayout />}>
          <Route index element={<Navigate to="profile" replace />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="users" element={<RequireFlag flag="users.manage"><UsersPage /></RequireFlag>} />
          <Route path="roles" element={<RequireFlag flag="roles.manage"><RolesPage /></RequireFlag>} />
          <Route path="pipelines" element={<RequireFlag flag="settings.manage"><PipelinesPage /></RequireFlag>} />
          <Route path="lists" element={<RequireFlag flag="settings.manage"><ListsPage /></RequireFlag>} />
          <Route path="tags" element={<RequireFlag flag="settings.manage"><TagsPage /></RequireFlag>} />
          <Route path="fields" element={<RequireFlag flag="settings.manage"><FieldsPage /></RequireFlag>} />
          <Route path="website" element={<RequireFlag flag="settings.manage"><WebsitePage /></RequireFlag>} />
          <Route path="import" element={<RequireFlag flag="settings.manage"><ImportPage /></RequireFlag>} />
          <Route path="automations" element={<RequireFlag flag="settings.manage"><AutomationsPage /></RequireFlag>} />
          <Route path="commissions" element={<RequireFlag flag="settings.manage"><CommissionsPage /></RequireFlag>} />
          <Route path="agency" element={<RequireFlag flag="settings.manage"><AgencyPage /></RequireFlag>} />
          <Route path="integrations" element={<RequireFlag flag="settings.manage"><IntegrationsPage /></RequireFlag>} />
          <Route path="document-templates" element={<RequireFlag flag="settings.manage"><DocumentTemplatesPage /></RequireFlag>} />
          <Route path="audit" element={<RequireFlag flag="audit.read"><AuditPage /></RequireFlag>} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <BrowserRouter>
          <SessionProvider>
            <ToastProvider>
              <App />
            </ToastProvider>
          </SessionProvider>
        </BrowserRouter>
      </I18nProvider>
    </QueryClientProvider>
  </StrictMode>,
);

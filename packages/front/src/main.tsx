import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PermissionFlag } from '@realvilla/shared';
import { lazy, StrictMode, Suspense, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, Route, RouterProvider, Routes, useLocation } from 'react-router-dom';
import { ApiError } from './api';
import { SessionProvider, useSession } from './auth';
import { I18nProvider } from './i18n';
import { ForgotPasswordPage, InvitePage, LoginPage, ResetPasswordPage } from './pages/Auth';
import { HomePage, Shell } from './pages/Shell';
import './index.css';
import { ThemeProvider } from './theme';
import { Loading, Logo, ToastProvider } from './ui';

// Each area loads on first visit, so the first screen stays light.
const ContactDetailPage = lazy(() => import('./pages/contacts/Detail').then((m) => ({ default: m.ContactDetailPage })));
const ContactsPage = lazy(() => import('./pages/contacts/List').then((m) => ({ default: m.ContactsPage })));
const DealDetailPage = lazy(() => import('./pages/deals/Detail').then((m) => ({ default: m.DealDetailPage })));
const DealsPage = lazy(() => import('./pages/deals/List').then((m) => ({ default: m.DealsPage })));
const DocumentsPage = lazy(() => import('./pages/documents/List').then((m) => ({ default: m.DocumentsPage })));
const DashboardPage = lazy(() => import('./pages/reports/Dashboard').then((m) => ({ default: m.DashboardPage })));
const LeadsInboxPage = lazy(() => import('./pages/leads/Inbox').then((m) => ({ default: m.LeadsInboxPage })));
const WhatsappInboxPage = lazy(() => import('./pages/whatsapp/Inbox').then((m) => ({ default: m.WhatsappInboxPage })));
const MarketingPage = lazy(() => import('./pages/marketing/MarketingPage').then((m) => ({ default: m.MarketingPage })));
const PropertyDetailPage = lazy(() => import('./pages/properties/Detail').then((m) => ({ default: m.PropertyDetailPage })));
const PropertiesPage = lazy(() => import('./pages/properties/List').then((m) => ({ default: m.PropertiesPage })));
const AgencyPage = lazy(() => import('./pages/settings/Agency').then((m) => ({ default: m.AgencyPage })));
const AuditPage = lazy(() => import('./pages/settings/Audit').then((m) => ({ default: m.AuditPage })));
const CommissionsPage = lazy(() => import('./pages/settings/Commissions').then((m) => ({ default: m.CommissionsPage })));
const ListsPage = lazy(() => import('./pages/settings/Customize').then((m) => ({ default: m.ListsPage })));
const PipelinesPage = lazy(() => import('./pages/settings/Customize').then((m) => ({ default: m.PipelinesPage })));
const TagsPage = lazy(() => import('./pages/settings/Customize').then((m) => ({ default: m.TagsPage })));
const FieldsPage = lazy(() => import('./pages/settings/Fields').then((m) => ({ default: m.FieldsPage })));
const ImportPage = lazy(() => import('./pages/settings/Import').then((m) => ({ default: m.ImportPage })));
const SettingsLayout = lazy(() => import('./pages/settings/Layout').then((m) => ({ default: m.SettingsLayout })));
const ProfilePage = lazy(() => import('./pages/settings/Profile').then((m) => ({ default: m.ProfilePage })));
const ConnectionsPage = lazy(() => import('./pages/settings/Connections').then((m) => ({ default: m.ConnectionsPage })));
const RolesPage = lazy(() => import('./pages/settings/Roles').then((m) => ({ default: m.RolesPage })));
const UsersPage = lazy(() => import('./pages/settings/Users').then((m) => ({ default: m.UsersPage })));
const WebsitePage = lazy(() => import('./pages/settings/Website').then((m) => ({ default: m.WebsitePage })));
const AutomationsPage = lazy(() => import('./pages/settings/Automations').then((m) => ({ default: m.AutomationsPage })));
const IntegrationsPage = lazy(() => import('./pages/settings/Integrations').then((m) => ({ default: m.IntegrationsPage })));
const DocumentTemplatesPage = lazy(() => import('./pages/settings/DocumentTemplates').then((m) => ({ default: m.DocumentTemplatesPage })));
const CalendarPage = lazy(() => import('./pages/work/Calendar').then((m) => ({ default: m.CalendarPage })));
const TasksPage = lazy(() => import('./pages/work/Tasks').then((m) => ({ default: m.TasksPage })));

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
    <Suspense fallback={<Loading />}>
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
        <Route path="whatsapp" element={<WhatsappInboxPage />} />
        <Route path="deals" element={<DealsPage />} />
        <Route path="deals/:id" element={<DealDetailPage />} />
        <Route path="documents" element={<DocumentsPage />} />
        <Route path="marketing" element={<MarketingPage />} />
        <Route path="calendar" element={<CalendarPage />} />
        <Route path="tasks" element={<TasksPage />} />
        <Route path="settings" element={<SettingsLayout />}>
          <Route index element={<Navigate to="profile" replace />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="connections" element={<ConnectionsPage />} />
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
    </Suspense>
  );
}

// A data router, so pages can hold the user back from losing unsaved changes (useBlocker).
const router = createBrowserRouter([
  {
    path: '*',
    element: (
      <SessionProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </SessionProvider>
    ),
  },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <RouterProvider router={router} />
      </I18nProvider>
    </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
);

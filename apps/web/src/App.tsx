import { Navigate, Route, Routes } from 'react-router-dom';
import { RoleRoute, RequireAuth } from './auth/guards';
import { AppShell } from './components/AppShell';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import CampaignsPage from './pages/CampaignsPage';
import CampaignDetailPage from './pages/CampaignDetailPage';
import PerformanceInputPage from './pages/PerformanceInputPage';
import AnalysisPage from './pages/AnalysisPage';
import ReportsPage from './pages/ReportsPage';
import UsersPage from './pages/UsersPage';
import AccessDeniedPage from './pages/AccessDeniedPage';
import NotFoundPage from './pages/NotFoundPage';

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route index element={<DashboardPage />} />
          <Route path="kampanye" element={<CampaignsPage />} />
          <Route path="kampanye/:campaignId" element={<CampaignDetailPage />} />
          <Route element={<RoleRoute allow={['marketing_staff']} />}>
            <Route path="input-performa" element={<PerformanceInputPage />} />
            <Route path="analisis" element={<AnalysisPage />} />
          </Route>
          <Route path="laporan" element={<ReportsPage />} />
          <Route element={<RoleRoute allow={['admin']} />}>
            <Route path="pengguna" element={<UsersPage />} />
          </Route>
          <Route path="akses-ditolak" element={<AccessDeniedPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

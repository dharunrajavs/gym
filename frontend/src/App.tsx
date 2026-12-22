import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { DashboardLayout } from './components/layout/DashboardLayout';
import { ProtectedRoute } from './components/layout/ProtectedRoute';
import { LoadingSkeleton, ToastNotification } from './components/ui';
import { AuthProvider } from './context/AuthContext';
import { useAuth } from './context/useAuth';

const LoginPage = lazy(() =>
  import('./pages/auth/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const AdminDashboard = lazy(() =>
  import('./pages/dashboards/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);
const TrainerDashboard = lazy(() =>
  import('./pages/dashboards/TrainerDashboard').then((m) => ({ default: m.TrainerDashboard }))
);
const TraineeDashboard = lazy(() =>
  import('./pages/dashboards/TraineeDashboard').then((m) => ({ default: m.TraineeDashboard }))
);
const TraineesPage = lazy(() =>
  import('./pages/trainees/TraineesPage').then((m) => ({ default: m.TraineesPage }))
);
const TraineeDetailPage = lazy(() =>
  import('./pages/trainees/TraineeDetailPage').then((m) => ({ default: m.TraineeDetailPage }))
);
const TrainersPage = lazy(() =>
  import('./pages/trainers/TrainersPage').then((m) => ({ default: m.TrainersPage }))
);
const WorkoutPlansPage = lazy(() =>
  import('./pages/workouts/WorkoutPlansPage').then((m) => ({ default: m.WorkoutPlansPage }))
);
const NutritionPlansPage = lazy(() =>
  import('./pages/nutrition/NutritionPlansPage').then((m) => ({ default: m.NutritionPlansPage }))
);
const MealLogsPage = lazy(() =>
  import('./pages/nutrition/MealLogsPage').then((m) => ({ default: m.MealLogsPage }))
);
const AuditLogsPage = lazy(() =>
  import('./pages/admin/AuditLogsPage').then((m) => ({ default: m.AuditLogsPage }))
);
const AiInsightsPage = lazy(() =>
  import('./pages/ai/AiInsightsPage').then((m) => ({ default: m.AiInsightsPage }))
);
const SchedulePage = lazy(() =>
  import('./pages/schedule/SchedulePage').then((m) => ({ default: m.SchedulePage }))
);
const WorkoutLogsPage = lazy(() =>
  import('./pages/logs/WorkoutLogsPage').then((m) => ({ default: m.WorkoutLogsPage }))
);
const MeasurementsPage = lazy(() =>
  import('./pages/measurements/MeasurementsPage').then((m) => ({ default: m.MeasurementsPage }))
);
const ProgressReportsPage = lazy(() =>
  import('./pages/progress/ProgressReportsPage').then((m) => ({
    default: m.ProgressReportsPage,
  }))
);
const FeedbackPage = lazy(() =>
  import('./pages/feedback/FeedbackPage').then((m) => ({ default: m.FeedbackPage }))
);
const ProfilePage = lazy(() =>
  import('./pages/settings/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);
const SettingsPage = lazy(() =>
  import('./pages/settings/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);

function RouteLoadingFallback() {
  return (
    <div className="min-h-[50vh] w-full space-y-6 p-4 sm:p-6">
      <LoadingSkeleton variant="cards" />
      <LoadingSkeleton variant="table" rows={4} />
    </div>
  );
}

function RootRedirect() {
  const { isAuthenticated, getDashboardHome } = useAuth();
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return <Navigate to={getDashboardHome()} replace />;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <ToastNotification />
        <Suspense fallback={<RouteLoadingFallback />}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/" element={<RootRedirect />} />

            <Route
              element={
                <ProtectedRoute>
                  <DashboardLayout />
                </ProtectedRoute>
              }
            >
              <Route
                path="/admin/dashboard"
                element={
                  <ProtectedRoute allowedRoles={['admin']}>
                    <AdminDashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/trainer/dashboard"
                element={
                  <ProtectedRoute allowedRoles={['trainer']}>
                    <TrainerDashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/trainee/dashboard"
                element={
                  <ProtectedRoute allowedRoles={['trainee']}>
                    <TraineeDashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/trainees"
                element={
                  <ProtectedRoute allowedRoles={['admin', 'trainer']}>
                    <TraineesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/trainees/:id"
                element={
                  <ProtectedRoute allowedRoles={['admin', 'trainer', 'trainee']}>
                    <TraineeDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/trainers"
                element={
                  <ProtectedRoute allowedRoles={['admin']}>
                    <TrainersPage />
                  </ProtectedRoute>
                }
              />
              <Route path="/workout-plans" element={<WorkoutPlansPage />} />
              <Route path="/nutrition-plans" element={<NutritionPlansPage />} />
              <Route path="/meal-logs" element={<MealLogsPage />} />
              <Route
                path="/audit-logs"
                element={
                  <ProtectedRoute allowedRoles={['admin']}>
                    <AuditLogsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/ai-insights"
                element={
                  <ProtectedRoute
                    allowedRoles={['admin', 'trainer', 'nutrition_professional', 'trainee']}
                  >
                    <AiInsightsPage />
                  </ProtectedRoute>
                }
              />
              <Route path="/schedule" element={<SchedulePage />} />
              <Route path="/workout-logs" element={<WorkoutLogsPage />} />
              <Route path="/measurements" element={<MeasurementsPage />} />
              <Route path="/progress" element={<ProgressReportsPage />} />
              <Route path="/feedback" element={<FeedbackPage />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route path="/settings" element={<SettingsPage />} />
            </Route>

            <Route path="*" element={<RootRedirect />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;

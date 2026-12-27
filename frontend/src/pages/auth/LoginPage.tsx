import { zodResolver } from '@hookform/resolvers/zod';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Dumbbell,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Shield,
  ShieldAlert,
  TrendingUp,
  User,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Navigate, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Button, Input, Modal, notify } from '../../components/ui';
import { useAuth } from '../../context/useAuth';
import { IS_MOCK_DATA_MODE, isFirebaseConfigured } from '../../services/firebase';
import { getMockDb, subscribeMockDb } from '../../services/mockStore';
import type { Trainee, UserRole } from '../../types';

const loginSchema = z.object({
  email: z.string().email('Please enter a valid email address.'),
  password: z.string().min(6, 'Password must be at least 6 characters.'),
  rememberMe: z.boolean(),
});

type LoginFormValues = z.infer<typeof loginSchema>;

const forgotPasswordSchema = z.object({
  email: z.string().email('Enter the account email to receive reset instructions.'),
});

type ForgotPasswordValues = z.infer<typeof forgotPasswordSchema>;

type PortalRoleOption = 'admin' | 'trainer' | 'trainee';

const ROLE_EMAILS_STORAGE_KEY = 'pulsetrack_remembered_role_emails_v1';

const PORTAL_ROLE_OPTIONS: Array<{
  role: PortalRoleOption;
  label: string;
  placeholder: string;
  demoEmail: string;
}> = [
  {
    role: 'admin',
    label: 'Admin',
    placeholder: 'admin@pulsetrack.com',
    demoEmail: 'admin@pulsetrack.demo',
  },
  {
    role: 'trainer',
    label: 'Trainer',
    placeholder: 'trainer@pulsetrack.com',
    demoEmail: 'trainer@pulsetrack.demo',
  },
  {
    role: 'trainee',
    label: 'Trainee',
    placeholder: 'trainee@pulsetrack.com',
    demoEmail: 'trainee@pulsetrack.demo',
  },
];

function getRememberedRoleEmails(): Partial<Record<PortalRoleOption, string>> {
  try {
    const raw = localStorage.getItem(ROLE_EMAILS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Partial<Record<PortalRoleOption, string>>) : {};
  } catch {
    return {};
  }
}

function saveRememberedRoleEmail(role: UserRole, email: string): void {
  if (role !== 'admin' && role !== 'trainer' && role !== 'trainee') return;
  try {
    const current = getRememberedRoleEmails();
    current[role] = email.trim();
    localStorage.setItem(ROLE_EMAILS_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage errors cleanly
  }
}

export function LoginPage() {
  const {
    isAuthenticated,
    authInitializing,
    login,
    loginWithGoogle,
    demoLogin,
    sendPasswordReset,
    getDashboardHome,
  } = useAuth();
  const navigate = useNavigate();

  const [selectedRole, setSelectedRole] = useState<PortalRoleOption>('admin');
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [demoLoadingRole, setDemoLoadingRole] = useState<UserRole | null>(null);
  const [demoTrainees, setDemoTrainees] = useState<Trainee[]>(() =>
    IS_MOCK_DATA_MODE ? getMockDb().trainees : []
  );
  const [selectedDemoTraineeId, setSelectedDemoTraineeId] = useState<string>(() => {
    if (!IS_MOCK_DATA_MODE) return '';
    const list = getMockDb().trainees;
    return (
      list.find(
        (t) => t.id === 'trainee-1' || t.email.trim().toLowerCase() === 'trainee@pulsetrack.demo'
      )?.id ??
      list[0]?.id ??
      ''
    );
  });
  const [forgotOpen, setForgotOpen] = useState(false);
  const firebaseReady = IS_MOCK_DATA_MODE || isFirebaseConfigured();

  useEffect(() => {
    if (!IS_MOCK_DATA_MODE) return;
    return subscribeMockDb(() => {
      const next = getMockDb().trainees;
      setDemoTrainees(next);
      setSelectedDemoTraineeId((prev) =>
        next.some((t) => t.id === prev)
          ? prev
          : (next.find(
              (t) =>
                t.id === 'trainee-1' || t.email.trim().toLowerCase() === 'trainee@pulsetrack.demo'
            )?.id ??
            next[0]?.id ??
            '')
      );
    });
  }, []);

  const {
    register,
    handleSubmit,
    setValue,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: IS_MOCK_DATA_MODE
        ? 'admin@pulsetrack.demo'
        : getRememberedRoleEmails().admin ?? '',
      password: IS_MOCK_DATA_MODE ? 'demo-password' : '',
      rememberMe: true,
    },
  });

  const forgotForm = useForm<ForgotPasswordValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });

  if (authInitializing) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 text-sm text-zinc-400">
        Restoring authentication session...
      </div>
    );
  }

  if (isAuthenticated) {
    return <Navigate to={getDashboardHome()} replace />;
  }

  const onSubmit = async (values: LoginFormValues) => {
    setAuthError(null);
    try {
      const session = await login(
        values.email,
        values.password,
        values.rememberMe,
        selectedRole
      );
      if (!IS_MOCK_DATA_MODE && values.rememberMe) {
        saveRememberedRoleEmail(session.user.role, session.user.email);
      }
      notify.success(`Welcome back, ${session.user.name}`);
      navigate(getDashboardHome(session.user.role), { replace: true });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign in.');
    }
  };

  const handleSelectRoleOption = (roleOption: PortalRoleOption) => {
    setSelectedRole(roleOption);
    setAuthError(null);
    const meta = PORTAL_ROLE_OPTIONS.find((item) => item.role === roleOption);
    if (!meta) return;
    if (IS_MOCK_DATA_MODE) {
      setValue('email', meta.demoEmail, { shouldValidate: false });
      setValue('password', 'demo-password', { shouldValidate: false });
      return;
    }
    const remembered = getRememberedRoleEmails()[roleOption] ?? '';
    setValue('email', remembered, { shouldValidate: false });
    setValue('password', '', { shouldValidate: false });
  };

  const handleDemoLogin = async (role: UserRole) => {
    setAuthError(null);
    setDemoLoadingRole(role);
    try {
      const session = await demoLogin(
        role,
        role === 'trainee' ? selectedDemoTraineeId || undefined : undefined
      );
      notify.info(
        `Signed in as Demo ${role.charAt(0).toUpperCase() + role.slice(1)}`,
        `${session.user.name} — frontend testing mode`
      );
      navigate(getDashboardHome(session.user.role), { replace: true });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Demo sign-in failed.');
    } finally {
      setDemoLoadingRole(null);
    }
  };

  const handleGoogleLogin = async () => {
    setAuthError(null);
    setGoogleLoading(true);
    try {
      const rememberMe = getValues('rememberMe');
      const session = await loginWithGoogle(rememberMe, selectedRole, selectedRole);
      if (!IS_MOCK_DATA_MODE && rememberMe) {
        saveRememberedRoleEmail(session.user.role, session.user.email);
      }
      notify.success(
        IS_MOCK_DATA_MODE
          ? `Signed in with Google (Demo ${session.user.role})`
          : `Welcome, ${session.user.name}`
      );
      navigate(getDashboardHome(session.user.role), { replace: true });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setGoogleLoading(false);
    }
  };

  const fillDemoCredentials = (email: string) => {
    setValue('email', email, { shouldValidate: true });
    setValue('password', 'demo-password', { shouldValidate: true });
  };

  const handleForgotSubmit = async (values: ForgotPasswordValues) => {
    try {
      await sendPasswordReset(values.email);
      notify.success(
        IS_MOCK_DATA_MODE ? 'Reset request recorded (Demo)' : 'Password reset email sent',
        IS_MOCK_DATA_MODE
          ? `If ${values.email} exists on the backend server, reset instructions would be sent.`
          : `If an account exists for ${values.email}, Firebase has dispatched password reset instructions.`
      );
      forgotForm.reset();
      setForgotOpen(false);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to send password reset.');
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-50 lg:grid lg:grid-cols-12">
      {/* Left Brand & Visual Panel */}
      <div className="hidden lg:flex lg:col-span-6 xl:col-span-7 flex-col justify-between border-r border-zinc-800/80 bg-black p-10 xl:p-14 text-white">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-600 text-white shadow-sm">
            <Activity className="h-5 w-5" />
          </div>
          <div>
            <span className="block text-base font-bold tracking-tight">PulseTrack Pro</span>
            <span className="block text-xs text-zinc-400">
              Fitness Progress &amp; Trainer Follow-Up Intelligence
            </span>
          </div>
        </div>

        <div className="my-auto max-w-xl space-y-8 py-10">
          <div className="space-y-3">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/15 px-3 py-1 text-xs font-medium text-red-400 ring-1 ring-red-500/30">
              Coaching Operations Platform
            </span>
            <h1 className="text-3xl font-bold tracking-tight text-white xl:text-4xl">
              Structured training oversight, body metrics, and follow-up accountability in one workspace.
            </h1>
            <p className="text-sm leading-relaxed text-zinc-400">
              Designed for fitness studios, personal trainers, and trainees to coordinate workout programs, meal schedules, session attendance, and verified progress records.
            </p>
          </div>

          {/* Clean Fitness Visual Snapshot Cards */}
          <div className="grid grid-cols-2 gap-4">
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/90 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-400">Session Adherence</span>
                <TrendingUp className="h-4 w-4 text-red-500" />
              </div>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-white">91.4%</p>
              <p className="mt-1 text-xs text-red-400">Sample studio benchmark</p>
            </div>

            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/90 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-400">Active Coaching Loops</span>
                <Users className="h-4 w-4 text-red-500" />
              </div>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-white">3 Roles</p>
              <p className="mt-1 text-xs text-zinc-400">Admin • Trainer • Trainee</p>
            </div>
          </div>

          <ul className="space-y-2.5 text-sm text-zinc-300">
            {[
              'Versioned workout plans & RD-approved nutrition schedules',
              'Monthly, weekly & daily training calendars with attendance status',
              'Chronological body measurements with automatic BMI calculation',
              'Structured trainer follow-up timelines and review tracking',
            ].map((item) => (
              <li key={item} className="flex items-center gap-2.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-red-500" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="text-xs text-zinc-500">
          Frontend client ready for REST API integration via Axios.
        </p>
      </div>

      {/* Right Authentication Form Panel */}
      <div className="flex min-h-screen flex-col justify-center bg-zinc-950 px-6 py-10 sm:px-10 lg:col-span-6 xl:col-span-5">
        <div className="mx-auto w-full max-w-md space-y-6">
          {/* Mobile Brand */}
          <div className="flex items-center gap-2.5 lg:hidden">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-red-600 text-white">
              <Activity className="h-5 w-5" />
            </div>
            <span className="text-base font-bold text-zinc-50">PulseTrack Pro</span>
          </div>

          <div className="space-y-1.5">
            <h2 className="text-2xl font-bold tracking-tight text-zinc-50">
              Welcome back
            </h2>
            <p className="text-sm text-zinc-400">
              Sign in to manage trainee progress, schedules, and follow-up records.
            </p>
          </div>

          {authError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-950/40 px-3.5 py-3 text-sm text-red-300"
            >
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{authError}</span>
            </div>
          )}

          {/* 3-Role Selection Switch */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Choose Account Role
            </span>
            <div className="grid grid-cols-3 gap-2">
              {PORTAL_ROLE_OPTIONS.map((option) => {
                const active = selectedRole === option.role;
                const Icon =
                  option.role === 'admin'
                    ? Shield
                    : option.role === 'trainer'
                      ? Dumbbell
                      : User;
                return (
                  <button
                    key={option.role}
                    type="button"
                    onClick={() => handleSelectRoleOption(option.role)}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'border-red-500 bg-red-600/15 text-red-300 shadow-2xs'
                        : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{option.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
            <Input
              label="Email address"
              type="email"
              placeholder={
                PORTAL_ROLE_OPTIONS.find((item) => item.role === selectedRole)?.placeholder ??
                'you@example.com'
              }
              autoComplete="email"
              leftAdornment={<Mail className="h-4 w-4" />}
              error={errors.email?.message}
              required
              {...register('email', { onChange: () => setAuthError(null) })}
            />

            <Input
              label="Password"
              type={showPassword ? 'text' : 'password'}
              placeholder="Enter your password"
              autoComplete="current-password"
              leftAdornment={<Lock className="h-4 w-4" />}
              rightAdornment={
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="text-zinc-400 hover:text-zinc-100 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              }
              error={errors.password?.message}
              required
              {...register('password', { onChange: () => setAuthError(null) })}
            />

            <div className="flex items-center justify-between">
              <label className="inline-flex items-center gap-2 text-sm text-zinc-400 cursor-pointer">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-red-600 focus:ring-red-500"
                  {...register('rememberMe')}
                />
                <span>Remember me</span>
              </label>

              <button
                type="button"
                onClick={() => {
                  setAuthError(null);
                  forgotForm.setValue('email', getValues('email').trim());
                  setForgotOpen(true);
                }}
                className="text-sm font-medium text-red-400 hover:text-red-300 cursor-pointer"
              >
                Forgot password?
              </button>
            </div>

          {!firebaseReady && (
            <div
              role="alert"
              className="rounded-xl border border-amber-500/30 bg-amber-950/30 px-3.5 py-3 text-xs text-amber-200"
            >
              Firebase backend mode is active (<code>VITE_USE_MOCK_DATA=false</code>), but Firebase web credentials are not configured in <code>frontend/.env</code>.
            </div>
          )}

          <Button
            type="submit"
            className="w-full"
            size="lg"
            isLoading={isSubmitting}
            rightIcon={<ArrowRight className="h-4 w-4" />}
          >
            Sign in as{' '}
            {PORTAL_ROLE_OPTIONS.find((item) => item.role === selectedRole)?.label ?? 'User'}
          </Button>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-zinc-800" />
            <span className="mx-3 shrink-0 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              or
            </span>
            <div className="flex-grow border-t border-zinc-800" />
          </div>

          <Button
            type="button"
            variant="outline"
            className="w-full"
            size="lg"
            isLoading={googleLoading}
            disabled={!firebaseReady}
            onClick={() => void handleGoogleLogin()}
            leftIcon={
              <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#EA4335"
                  d="M12 10.2v3.9h5.45c-.24 1.25-.95 2.31-2.02 3.02l3.27 2.54c1.91-1.76 3.01-4.35 3.01-7.43 0-.72-.06-1.41-.19-2.03H12z"
                />
                <path
                  fill="#4285F4"
                  d="M21.52 12.24c0-.72-.06-1.41-.19-2.04H12v3.9h5.45a4.66 4.66 0 0 1-2.02 3.06v2.54h3.27c1.91-1.76 2.82-4.36 2.82-7.46z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.27 14.32a4.83 4.83 0 0 1 0-3.04V8.66H1.98a9.98 9.98 0 0 0 0 8.98l3.29-2.55z"
                />
                <path
                  fill="#34A853"
                  d="M12 22c2.7 0 4.96-.89 6.62-2.41l-3.27-2.54c-.9.6-2.05.96-3.35.96-2.58 0-4.76-1.74-5.54-4.08l-3.29 2.55C4.83 19.77 8.15 22 12 22z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.99c1.47 0 2.78.51 3.82 1.5l2.86-2.86C16.95 3.01 14.7 2 12 2 8.15 2 4.83 4.23 3.17 7.45l3.29 2.55C7.24 7.73 9.42 5.99 12 5.99z"
                />
              </svg>
            }
          >
            Continue with Google
          </Button>
          </form>

          {!IS_MOCK_DATA_MODE && firebaseReady && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3.5 text-xs text-zinc-400 space-y-1.5">
              <p className="font-semibold text-zinc-200">Live Database Sign-In (Firebase)</p>
              <p className="leading-relaxed">
                Select the account&apos;s matching role above, then sign in with your registered email/password or click <strong>Continue with Google</strong> for Google-linked accounts. If a Google-only account needs password login, use <strong>Forgot password?</strong> to set one.
              </p>
              <p className="text-[11px] text-zinc-500">
                Local mock credentials (<code>demo-password</code>) are disabled while connected to Firebase (<code>VITE_USE_MOCK_DATA=false</code>).
              </p>
            </div>
          )}

          {/* Demo Testing Mode (Mock/Dev Only) */}
          {IS_MOCK_DATA_MODE && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/80 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                  Demo Quick-Login (Frontend Testing)
                </span>
                <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-semibold text-red-400 ring-1 ring-red-500/30">
                  Not Real Security
                </span>
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Test each role’s dashboard and permissions using sample accounts. Demo login is strictly for frontend preview and does not provide authentication security.
              </p>
              <div className="grid grid-cols-3 gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  isLoading={demoLoadingRole === 'admin'}
                  onClick={() => void handleDemoLogin('admin')}
                >
                  Admin
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  isLoading={demoLoadingRole === 'trainer'}
                  onClick={() => void handleDemoLogin('trainer')}
                >
                  Trainer
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  isLoading={demoLoadingRole === 'trainee'}
                  onClick={() => void handleDemoLogin('trainee')}
                >
                  Trainee
                </Button>
              </div>
              {demoTrainees.length > 0 && (
                <div className="space-y-1">
                  <label
                    htmlFor="demo-trainee-select"
                    className="block text-[11px] font-medium text-zinc-400"
                  >
                    Demo Trainee Account
                  </label>
                  <select
                    id="demo-trainee-select"
                    value={selectedDemoTraineeId}
                    onChange={(e) => setSelectedDemoTraineeId(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-red-500 focus:outline-none"
                  >
                    {demoTrainees.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.email})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[11px] text-zinc-500">
                <span>Fill form:</span>
                <button
                  type="button"
                  onClick={() => fillDemoCredentials('admin@pulsetrack.demo')}
                  className="underline hover:text-red-400 cursor-pointer"
                >
                  admin@pulsetrack.demo
                </button>
                <button
                  type="button"
                  onClick={() => fillDemoCredentials('trainer@pulsetrack.demo')}
                  className="underline hover:text-red-400 cursor-pointer"
                >
                  trainer@pulsetrack.demo
                </button>
                <button
                  type="button"
                  onClick={() => fillDemoCredentials('trainee@pulsetrack.demo')}
                  className="underline hover:text-red-400 cursor-pointer"
                >
                  trainee@pulsetrack.demo
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Forgot Password Modal */}
      <Modal
        isOpen={forgotOpen}
        onClose={() => setForgotOpen(false)}
        title="Reset / set password"
        description="Enter your registered email address to receive a Firebase password reset link."
        size="sm"
      >
        <form onSubmit={forgotForm.handleSubmit(handleForgotSubmit)} className="space-y-4">
          <Input
            label="Account email"
            type="email"
            placeholder="name@company.com"
            error={forgotForm.formState.errors.email?.message}
            required
            {...forgotForm.register('email')}
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setForgotOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Send reset request</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

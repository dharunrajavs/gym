import { Bell, RotateCcw, Save, Sliders, UserCog } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Button,
  Card,
  ConfirmationDialog,
  PageHeader,
  notify,
} from '../../components/ui';
import { useAuth } from '../../context/useAuth';
import { authService } from '../../services/apiService';
import type { UserPreferences } from '../../types';

const DEFAULT_PREFS: UserPreferences = {
  emailNotifications: true,
  workoutReminders: true,
  followUpAlerts: true,
  measurementReminders: true,
  compactSidebar: false,
  unitSystem: 'metric',
};

export function SettingsPage() {
  const { user, isDemoMode, updatePreferences } = useAuth();
  const [prefs, setPrefs] = useState<UserPreferences>(
    () => user?.preferences ?? DEFAULT_PREFS
  );
  const [saving, setSaving] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  const togglePref = (key: keyof Omit<UserPreferences, 'unitSystem'>) => {
    setPrefs((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await updatePreferences(prefs);
      notify.success('Preferences saved');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to save preferences.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDemo = () => {
    authService.resetDemoDatabase();
    setResetConfirmOpen(false);
    notify.info('Sample demo database restored', 'Reload any page to see fresh sample records.');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        subtitle="Configure notification alerts and frontend workspace preferences."
        actions={
          <Link to="/profile">
            <Button variant="outline" size="sm" leftIcon={<UserCog className="h-4 w-4" />}>
              Edit Profile &amp; Password
            </Button>
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card
          title="Notification Preferences"
          description="Control which alerts appear in your coaching workflow"
          action={<Bell className="h-4 w-4 text-zinc-500" />}
        >
          <div className="divide-y divide-zinc-800">
            {(
              [
                {
                  key: 'emailNotifications',
                  title: 'Email summaries',
                  desc: 'Receive daily digests of scheduled workouts and check-ins.',
                },
                {
                  key: 'workoutReminders',
                  title: 'Workout schedule reminders',
                  desc: 'Remind trainees and coaches ahead of upcoming sessions.',
                },
                {
                  key: 'followUpAlerts',
                  title: 'Trainer follow-up alerts',
                  desc: 'Notify when feedback requires a follow-up review or missed session check.',
                },
                {
                  key: 'measurementReminders',
                  title: 'Body measurement prompts',
                  desc: 'Bi-weekly reminders to log weight and circumference metrics.',
                },
              ] as const
            ).map((item) => (
              <label
                key={item.key}
                className="flex items-center justify-between gap-4 py-3.5 first:pt-0 last:pb-0 cursor-pointer"
              >
                <div>
                  <p className="text-sm font-medium text-zinc-100">{item.title}</p>
                  <p className="text-xs text-zinc-400">{item.desc}</p>
                </div>
                <input
                  type="checkbox"
                  checked={prefs[item.key]}
                  onChange={() => togglePref(item.key)}
                  className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-red-600 focus:ring-red-500"
                />
              </label>
            ))}
          </div>
        </Card>

        <Card
          title="Application Preferences"
          description="Display layout and metric standards"
          action={<Sliders className="h-4 w-4 text-zinc-500" />}
        >
          <div className="space-y-4">
            <label className="flex items-center justify-between gap-4 rounded-xl border border-zinc-800 bg-zinc-950/50 p-3.5 cursor-pointer">
              <div>
                <p className="text-sm font-medium text-zinc-100">Default compact sidebar</p>
                <p className="text-xs text-zinc-400">
                  Start desktop sessions with the navigation sidebar collapsed.
                </p>
              </div>
              <input
                type="checkbox"
                checked={prefs.compactSidebar}
                onChange={() => togglePref('compactSidebar')}
                className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-red-600 focus:ring-red-500"
              />
            </label>

            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 text-xs text-zinc-400">
              <p className="font-semibold text-zinc-100">Measurement Units</p>
              <p className="mt-0.5">
                Standardized on <strong className="text-zinc-200">Metric (kg / cm)</strong> across all body measurement forms, BMI calculations, and progress charts.
              </p>
            </div>

            {isDemoMode && (
              <div className="rounded-xl border border-red-500/30 bg-red-950/25 p-3.5 space-y-2">
                <p className="text-xs font-semibold text-red-300">Demo Sandbox Data</p>
                <p className="text-xs text-red-200/80">
                  Changes made in demo mode are stored in your browser’s local storage. Reset to restore original sample records.
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                  onClick={() => setResetConfirmOpen(true)}
                >
                  Reset Sample Data
                </Button>
              </div>
            )}
          </div>
        </Card>
      </div>

      <div className="flex justify-end">
        <Button onClick={() => void handleSave()} isLoading={saving} leftIcon={<Save className="h-4 w-4" />}>
          Save All Preferences
        </Button>
      </div>

      <ConfirmationDialog
        isOpen={resetConfirmOpen}
        onClose={() => setResetConfirmOpen(false)}
        onConfirm={handleResetDemo}
        title="Reset Demo Sample Data"
        message="This will clear any trainees, workout logs, measurements, or feedback you created locally and restore the initial sample dataset."
        confirmLabel="Reset Data"
        variant="warning"
      />
    </div>
  );
}

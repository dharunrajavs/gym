import { format, isValid, parseISO, startOfWeek } from 'date-fns';
import { BarChart3, CheckCircle2, Dumbbell, Scale, Target } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Card,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  ProgressBar,
  SampleDataBanner,
  StatCard,
  StatusBadge,
} from '../../components/ui';
import { useAuth } from '../../context/useAuth';
import {
  measurementService,
  scheduleService,
  traineeService,
  workoutLogService,
} from '../../services/apiService';
import type { BodyMeasurement, Trainee, WorkoutLog, WorkoutSchedule } from '../../types';
import { addDaysIso, FITNESS_GOAL_LABELS, formatDate } from '../../utils/formatters';
import { resolveEffectiveScheduleStatus } from '../../utils/scheduleStatus';

export function ProgressReportsPage() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSample, setIsSample] = useState(true);

  const [trainees, setTrainees] = useState<Trainee[]>([]);
  const [measurements, setMeasurements] = useState<BodyMeasurement[]>([]);
  const [logs, setLogs] = useState<WorkoutLog[]>([]);
  const [schedules, setSchedules] = useState<WorkoutSchedule[]>([]);

  const [selectedTraineeId, setSelectedTraineeId] = useState<string>('');
  const [dateRange, setDateRange] = useState<'30d' | '90d' | 'all'>('all');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const userId = user?.id;
  const userRole = user?.role;

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tRes, mRes, lRes, sRes] = await Promise.all([
        traineeService.list(),
        measurementService.list(),
        workoutLogService.list(),
        scheduleService.list(),
      ]);

      const visibleTrainees =
        userRole === 'trainee'
          ? tRes.data.filter((t) => t.id === userId)
          : userRole === 'trainer'
            ? tRes.data.filter((t) => t.assignedTrainerId === userId)
            : tRes.data;

      setTrainees(visibleTrainees);
      setMeasurements(mRes.data);
      setLogs(lRes.data);
      setSchedules(sRes.data);
      setSelectedTraineeId((prev) => prev || visibleTrainees[0]?.id || '');
      setIsSample(tRes.isSampleData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load progress analytics.');
    } finally {
      setLoading(false);
    }
  }, [userId, userRole]);

  useEffect(() => {
    let active = true;
    Promise.all([
      traineeService.list(),
      measurementService.list(),
      workoutLogService.list(),
      scheduleService.list(),
    ])
      .then(([tRes, mRes, lRes, sRes]) => {
        if (!active) return;
        const visibleTrainees =
          userRole === 'trainee'
            ? tRes.data.filter((t) => t.id === userId)
            : userRole === 'trainer'
              ? tRes.data.filter((t) => t.assignedTrainerId === userId)
              : tRes.data;
        setTrainees(visibleTrainees);
        setMeasurements(mRes.data);
        setLogs(lRes.data);
        setSchedules(sRes.data);
        setSelectedTraineeId((prev) => prev || visibleTrainees[0]?.id || '');
        setIsSample(tRes.isSampleData);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load progress analytics.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId, userRole]);

  const activeTrainee = useMemo(
    () => trainees.find((t) => t.id === selectedTraineeId) ?? trainees[0] ?? null,
    [trainees, selectedTraineeId]
  );

  const rangeCutoff = useMemo(
    () =>
      dateRange === '30d' ? addDaysIso(-30) : dateRange === '90d' ? addDaysIso(-90) : '2000-01-01',
    [dateRange]
  );

  const filteredMeasurements = useMemo(() => {
    if (!activeTrainee) return [];
    return measurements
      .filter((m) => m.traineeId === activeTrainee.id && m.measurementDate >= rangeCutoff)
      .sort((a, b) => a.measurementDate.localeCompare(b.measurementDate));
  }, [measurements, activeTrainee, rangeCutoff]);

  const traineeLogs = useMemo(() => {
    if (!activeTrainee) return [];
    return logs.filter(
      (l) => l.traineeId === activeTrainee.id && l.workoutDate >= rangeCutoff
    );
  }, [logs, activeTrainee, rangeCutoff]);

  const unmatchedScheduleOutcomes = useMemo(() => {
    if (!activeTrainee) return [];
    return schedules
      .filter((s) => s.traineeId === activeTrainee.id && s.date >= rangeCutoff)
      .map((s) => ({
        schedule: s,
        resolved: resolveEffectiveScheduleStatus(s, logs, nowMs, schedules),
      }))
      .filter(
        ({ resolved }) =>
          !resolved.matchingLog &&
          (resolved.status === 'completed' ||
            resolved.status === 'missed' ||
            resolved.status === 'excused')
      );
  }, [schedules, logs, activeTrainee, rangeCutoff, nowMs]);

  const weightChartData = useMemo(
    () =>
      filteredMeasurements.map((m) => ({
        date: formatDate(m.measurementDate, 'MMM d'),
        weightKg: m.weightKg,
        bodyFatPct: m.bodyFatPct,
        waistCm: m.waistCm,
      })),
    [filteredMeasurements]
  );

  const weeklySeries = useMemo(() => {
    const buckets = new Map<
      string,
      { label: string; completed: number; missed: number; excused: number }
    >();
    const addOutcome = (dateStr: string, status: 'completed' | 'missed' | 'excused' | string) => {
      const parsed = dateStr ? parseISO(dateStr) : null;
      if (!parsed || !isValid(parsed)) return;
      const wkStart = startOfWeek(parsed, { weekStartsOn: 1 });
      const key = format(wkStart, 'yyyy-MM-dd');
      const bucket = buckets.get(key) ?? {
        label: format(wkStart, 'MMM d'),
        completed: 0,
        missed: 0,
        excused: 0,
      };
      if (status === 'completed') bucket.completed += 1;
      else if (status === 'missed') bucket.missed += 1;
      else if (status === 'excused') bucket.excused += 1;
      buckets.set(key, bucket);
    };

    for (const log of traineeLogs) {
      addOutcome(log.workoutDate, log.status);
    }
    for (const { schedule, resolved } of unmatchedScheduleOutcomes) {
      addOutcome(schedule.date, resolved.status);
    }

    return Array.from(buckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-8)
      .map(([, val]) => ({
        week: val.label,
        completed: val.completed,
        missed: val.missed,
        excused: val.excused,
      }));
  }, [traineeLogs, unmatchedScheduleOutcomes]);

  const monthlyActivity = useMemo(() => {
    const buckets = new Map<string, { sessions: number; totalMinutes: number }>();
    for (const log of traineeLogs) {
      if (log.status !== 'completed') continue;
      const parsed = log.workoutDate ? parseISO(log.workoutDate) : null;
      if (!parsed || !isValid(parsed)) continue;
      const key = format(parsed, 'yyyy-MM');
      const entry = buckets.get(key) ?? { sessions: 0, totalMinutes: 0 };
      entry.sessions += 1;
      entry.totalMinutes += log.durationMinutes ?? 0;
      buckets.set(key, entry);
    }
    return Array.from(buckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-6)
      .map(([monthKey, val]) => ({
        month: format(parseISO(`${monthKey}-01`), 'MMM yyyy'),
        sessions: val.sessions,
        avgMinutes: val.sessions > 0 ? Math.round(val.totalMinutes / val.sessions) : 0,
      }));
  }, [traineeLogs]);

  if (loading) {
    return (
      <div className="space-y-6">
        <LoadingSkeleton variant="cards" />
        <LoadingSkeleton variant="table" rows={4} />
      </div>
    );
  }

  if (error) {
    return <ErrorState message={error} onRetry={() => void loadData()} />;
  }

  const completedCount =
    traineeLogs.filter((l) => l.status === 'completed').length +
    unmatchedScheduleOutcomes.filter((o) => o.resolved.status === 'completed').length;
  const totalEvaluatedSessions =
    traineeLogs.length +
    unmatchedScheduleOutcomes.filter((o) => o.resolved.status !== 'excused').length;
  const adherencePct =
    totalEvaluatedSessions > 0 ? Math.round((completedCount / totalEvaluatedSessions) * 100) : 0;

  let goalProgressPct = 0;
  if (activeTrainee && activeTrainee.targetWeightKg !== undefined) {
    const { initialWeightKg, currentWeightKg, targetWeightKg } = activeTrainee;
    const totalNeeded = Math.abs(initialWeightKg - targetWeightKg);
    if (totalNeeded === 0) {
      goalProgressPct = 100;
    } else if (targetWeightKg < initialWeightKg) {
      const lost = Math.max(0, initialWeightKg - currentWeightKg);
      goalProgressPct = Math.min(100, Math.round((lost / totalNeeded) * 100));
    } else {
      const gained = Math.max(0, currentWeightKg - initialWeightKg);
      goalProgressPct = Math.min(100, Math.round((gained / totalNeeded) * 100));
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Progress Reports & Analytics"
        subtitle="Visual analytics for weight trajectory, workout completion, body measurements, and goal progress."
        badge={
          isSample ? (
            <StatusBadge label="Sample Demonstration Analytics" tone="indigo" />
          ) : (
            <StatusBadge label="Live Firebase Analytics" tone="success" />
          )
        }
      />

      {isSample && (
        <SampleDataBanner label="Sample Data Notice — Charts below combine recorded sample measurements and demonstration monthly aggregates. Do not treat sample data as live clinical metrics." />
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/90 p-4 shadow-2xs">
        <div className="flex flex-wrap items-center gap-3">
          {user?.role !== 'trainee' && trainees.length > 0 && (
            <label className="inline-flex items-center gap-2 text-xs text-zinc-400">
              <span>Trainee:</span>
              <select
                aria-label="Trainee"
                value={activeTrainee?.id ?? ''}
                onChange={(e) => setSelectedTraineeId(e.target.value)}
                className="h-9.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm font-medium text-zinc-200 transition-colors hover:border-zinc-700 focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/20 cursor-pointer"
              >
                {trainees.map((t) => (
                  <option key={t.id} value={t.id} className="bg-zinc-900">
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="inline-flex items-center rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-xs">
            {(
              [
                { id: '30d', label: 'Last 30 Days' },
                { id: '90d', label: 'Last 90 Days' },
                { id: 'all', label: 'All Time' },
              ] as const
            ).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setDateRange(r.id)}
                className={`rounded-md px-3 py-1.5 font-medium cursor-pointer ${
                  dateRange === r.id
                    ? 'bg-red-600 text-white'
                    : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        {activeTrainee && (
          <span className="text-xs text-zinc-400">
            Goal: <strong className="text-zinc-100">{FITNESS_GOAL_LABELS[activeTrainee.fitnessGoal]}</strong>
          </span>
        )}
      </div>

      {/* KPI Row */}
      {activeTrainee && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            title="Current vs Target"
            value={`${activeTrainee.currentWeightKg} kg`}
            subtitle={
              activeTrainee.targetWeightKg
                ? `Target: ${activeTrainee.targetWeightKg} kg`
                : 'Performance target'
            }
            icon={<Scale className="h-5 w-5" />}
            tone="indigo"
          />
          <StatCard
            title="Goal Progress"
            value={`${goalProgressPct}%`}
            subtitle={`From ${activeTrainee.initialWeightKg} kg start`}
            icon={<Target className="h-5 w-5" />}
            tone="success"
          />
          <StatCard
            title="Logged Completion"
            value={`${adherencePct}%`}
            subtitle={`${completedCount} of ${totalEvaluatedSessions} sessions`}
            icon={<CheckCircle2 className="h-5 w-5" />}
            tone="indigo"
          />
          <StatCard
            title="Measurement Check-Ins"
            value={filteredMeasurements.length}
            subtitle="In selected date range"
            icon={<BarChart3 className="h-5 w-5" />}
            tone="slate"
          />
        </div>
      )}

      {/* Goal Progress Indicator Card */}
      {activeTrainee && (
        <Card title="Goal Progress Indicator">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <ProgressBar
              label={`Weight Target Milestone (${activeTrainee.initialWeightKg} kg → ${
                activeTrainee.targetWeightKg ?? activeTrainee.currentWeightKg
              } kg)`}
              value={goalProgressPct}
              tone="indigo"
            />
            <ProgressBar
              label="Workout Adherence Rate"
              value={adherencePct}
              tone="success"
            />
          </div>
        </Card>
      )}

      {/* Charts Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card
          title={isSample ? 'Weight & Waist Progress (Sample)' : 'Weight & Waist Progress'}
          description="Filtered chronological body measurements"
        >
          {weightChartData.length < 2 ? (
            <EmptyState
              title="Insufficient measurement points"
              description="Record at least two measurements in this date range to render the weight progress chart."
            />
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={weightChartData}
                  margin={{ top: 10, right: 16, left: -12, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                  <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#a1a1aa' }} />
                  <YAxis tick={{ fontSize: 12, fill: '#a1a1aa' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#18181b',
                      borderRadius: '0.75rem',
                      borderColor: '#27272a',
                      color: '#fafafa',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', color: '#a1a1aa' }} />
                  <Line
                    type="monotone"
                    dataKey="weightKg"
                    name="Weight (kg)"
                    stroke="#ef4444"
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: '#ef4444' }}
                  />
                  <Line
                    type="monotone"
                    dataKey="waistCm"
                    name="Waist (cm)"
                    stroke="#10b981"
                    strokeWidth={2}
                    connectNulls
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card
          title={
            isSample
              ? 'Weekly Workout Summary (Sample Studio Data)'
              : 'Weekly Workout Summary'
          }
          description="Completed, excused, and missed workouts by week"
        >
          {weeklySeries.length === 0 ? (
            <EmptyState
              title="No weekly summary yet"
              description="Weekly workout completion metrics populate once logs are recorded."
            />
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={weeklySeries}
                  margin={{ top: 10, right: 16, left: -12, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                  <XAxis dataKey="week" tick={{ fontSize: 12, fill: '#a1a1aa' }} />
                  <YAxis tick={{ fontSize: 12, fill: '#a1a1aa' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#18181b',
                      borderRadius: '0.75rem',
                      borderColor: '#27272a',
                      color: '#fafafa',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', color: '#a1a1aa' }} />
                  <Bar dataKey="completed" name="Completed" fill="#ef4444" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="excused" name="Excused" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="missed" name="Missed" fill="#71717a" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      {/* Monthly Activity + Measurement History */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card
          className="lg:col-span-5"
          title={isSample ? 'Monthly Activity (Sample)' : 'Monthly Activity'}
          description="Total completed sessions per month"
        >
          {monthlyActivity.length === 0 ? (
            <EmptyState
              title="No completed sessions yet"
              description="Monthly session totals appear once completed workout logs exist in this range."
            />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={monthlyActivity}
                  margin={{ top: 10, right: 12, left: -16, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                  <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#a1a1aa' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#a1a1aa' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#18181b',
                      borderRadius: '0.75rem',
                      borderColor: '#27272a',
                      color: '#fafafa',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="sessions"
                    name="Completed Sessions"
                    stroke="#ef4444"
                    fill="#7f1d1d"
                    fillOpacity={0.35}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card
          className="lg:col-span-7"
          title="Measurement History"
          description="Chronological log for the selected trainee"
        >
          {filteredMeasurements.length === 0 ? (
            <EmptyState
              title="No measurements in range"
              description="Expand the date range or log a new measurement."
              icon={<Dumbbell className="h-6 w-6" />}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-zinc-800 text-zinc-400">
                    <th className="py-2 pr-4">Date</th>
                    <th className="py-2 pr-4">Weight</th>
                    <th className="py-2 pr-4">BMI</th>
                    <th className="py-2 pr-4">Waist</th>
                    <th className="py-2">Body Fat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {[...filteredMeasurements].reverse().map((m) => (
                    <tr key={m.id}>
                      <td className="py-2.5 pr-4 font-medium text-zinc-100">
                        {formatDate(m.measurementDate)}
                      </td>
                      <td className="py-2.5 pr-4 tabular-nums">{m.weightKg} kg</td>
                      <td className="py-2.5 pr-4 tabular-nums">{m.bmi}</td>
                      <td className="py-2.5 pr-4 tabular-nums">{m.waistCm} cm</td>
                      <td className="py-2.5 tabular-nums">
                        {m.bodyFatPct !== undefined ? `${m.bodyFatPct}%` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

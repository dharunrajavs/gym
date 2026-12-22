import {
  Apple,
  CalendarDays,
  CheckCircle2,
  Dumbbell,
  MessageSquareText,
  Scale,
  Target,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { RoleAiAssistantPanel } from '../../components/ai/RoleAiAssistantPanel';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  ProgressBar,
  SampleDataBanner,
  StatCard,
  StatusBadge,
  TraineeWorkoutActionButton,
  getStatusTone,
  notify,
} from '../../components/ui';
import { useAuth } from '../../context/useAuth';
import {
  feedbackService,
  measurementService,
  nutritionPlanService,
  scheduleService,
  traineeService,
  workoutLogService,
  workoutPlanService,
} from '../../services/apiService';
import type {
  BodyMeasurement,
  NutritionPlan,
  ProgressFeedback,
  Trainee,
  WorkoutLog,
  WorkoutPlan,
  WorkoutSchedule,
} from '../../types';
import {
  FITNESS_GOAL_LABELS,
  formatDate,
  formatDateTime,
  formatTimeRange12Hour,
  getTodayIso,
  MEAL_CATEGORY_LABELS,
  REVIEW_STATUS_LABELS,
  SESSION_STATUS_LABELS,
} from '../../utils/formatters';
import { resolveEffectiveScheduleStatus } from '../../utils/scheduleStatus';

export function TraineeDashboard() {
  const todayIso = getTodayIso();
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSample, setIsSample] = useState(true);
  const [activeActionId, setActiveActionId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const [trainee, setTrainee] = useState<Trainee | null>(null);
  const [schedules, setSchedules] = useState<WorkoutSchedule[]>([]);
  const [logs, setLogs] = useState<WorkoutLog[]>([]);
  const [measurements, setMeasurements] = useState<BodyMeasurement[]>([]);
  const [feedback, setFeedback] = useState<ProgressFeedback[]>([]);
  const [nutritionPlan, setNutritionPlan] = useState<NutritionPlan | null>(null);
  const [workoutPlan, setWorkoutPlan] = useState<WorkoutPlan | null>(null);

  const targetId = user?.role === 'trainee' ? user.id : 'trainee-1';

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tRes, sRes, lRes, mRes, fbRes, nRes, wpRes] = await Promise.all([
        traineeService.getById(targetId),
        scheduleService.list(),
        workoutLogService.list(),
        measurementService.list(targetId),
        feedbackService.list(),
        nutritionPlanService.list(),
        workoutPlanService.list(),
      ]);

      const profile = tRes.data;
      setTrainee(profile);
      setSchedules(sRes.data.filter((s) => s.traineeId === profile.id));
      setLogs(lRes.data.filter((l) => l.traineeId === profile.id));
      setMeasurements(mRes.data);
      setFeedback(fbRes.data.filter((f) => f.traineeId === profile.id));
      const matchedNutrition =
        nRes.data.find((np) => np.id === profile.currentNutritionPlanId) ??
        nRes.data.find((np) => np.assignedTraineeIds.includes(profile.id)) ??
        null;
      setNutritionPlan(matchedNutrition);
      setWorkoutPlan(
        wpRes.data.find((wp) => wp.id === profile.currentWorkoutPlanId) ??
          wpRes.data.find((wp) => wp.assignedTraineeIds.includes(profile.id)) ??
          null
      );
      setIsSample(tRes.isSampleData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load your dashboard.');
    } finally {
      setLoading(false);
    }
  }, [targetId]);

  useEffect(() => {
    let active = true;
    Promise.all([
      traineeService.getById(targetId),
      scheduleService.list(),
      workoutLogService.list(),
      measurementService.list(targetId),
      feedbackService.list(),
      nutritionPlanService.list(),
      workoutPlanService.list(),
    ])
      .then(([tRes, sRes, lRes, mRes, fbRes, nRes, wpRes]) => {
        if (!active) return;
        const profile = tRes.data;
        setTrainee(profile);
        setSchedules(sRes.data.filter((s) => s.traineeId === profile.id));
        setLogs(lRes.data.filter((l) => l.traineeId === profile.id));
        setMeasurements(mRes.data);
        setFeedback(fbRes.data.filter((f) => f.traineeId === profile.id));
        const matchedNutrition =
          nRes.data.find((np) => np.id === profile.currentNutritionPlanId) ??
          nRes.data.find((np) => np.assignedTraineeIds.includes(profile.id)) ??
          null;
        setNutritionPlan(matchedNutrition);
        setWorkoutPlan(
          wpRes.data.find((wp) => wp.id === profile.currentWorkoutPlanId) ??
            wpRes.data.find((wp) => wp.assignedTraineeIds.includes(profile.id)) ??
            null
        );
        setIsSample(tRes.isSampleData);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load your dashboard.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [targetId]);

  useEffect(() => {
    if (!targetId) return;
    return scheduleService.subscribe((next) => {
      setSchedules(next.filter((s) => s.traineeId === targetId));
    });
  }, [targetId]);

  if (loading) {
    return (
      <div className="space-y-6">
        <LoadingSkeleton variant="cards" />
        <LoadingSkeleton variant="detail" />
      </div>
    );
  }

  if (error || !trainee) {
    return (
      <ErrorState
        message={error ?? 'Trainee profile unavailable.'}
        onRetry={() => void loadData()}
      />
    );
  }

  const effectiveSchedules = schedules.map((s) => ({
    ...s,
    status: resolveEffectiveScheduleStatus(s, logs, nowMs, schedules).status,
  }));

  const unmatchedMissedCount = effectiveSchedules.filter(
    (s) =>
      s.status === 'missed' &&
      !resolveEffectiveScheduleStatus(s, logs, nowMs, schedules).matchingLog
  ).length;
  const completedLogs = logs.filter((l) => l.status === 'completed').length;
  const totalLogs = logs.length + unmatchedMissedCount;
  const completionPct = totalLogs > 0 ? Math.round((completedLogs / totalLogs) * 100) : 0;

  const handleStartWorkout = async (schedule: WorkoutSchedule) => {
    setActiveActionId(schedule.id);
    try {
      const res = await scheduleService.startWorkout(schedule.id, logs, schedules);
      setSchedules((prev) => prev.map((s) => (s.id === res.data.id ? res.data : s)));
      notify.success('Workout started', `"${res.data.sessionTitle}" is now In Progress.`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to start workout.');
    } finally {
      setActiveActionId(null);
    }
  };

  const handleCompleteWorkout = async (schedule: WorkoutSchedule) => {
    setActiveActionId(schedule.id);
    try {
      const res = await scheduleService.completeWorkout(schedule.id, logs, schedules);
      setSchedules((prev) => prev.map((s) => (s.id === res.data.id ? res.data : s)));
      notify.success('Workout completed', `"${res.data.sessionTitle}" marked Completed.`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to complete workout.');
    } finally {
      setActiveActionId(null);
    }
  };

  const handleSubmitExcuse = async (schedule: WorkoutSchedule, reason: string) => {
    setActiveActionId(schedule.id);
    try {
      const res = await scheduleService.submitExcuse(schedule.id, reason, logs, schedules);
      setSchedules((prev) => prev.map((s) => (s.id === res.data.id ? res.data : s)));
      notify.success('Excuse submitted', `"${res.data.sessionTitle}" marked Excused.`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to submit excuse.');
      throw err;
    } finally {
      setActiveActionId(null);
    }
  };

  const STATUS_PRIORITY: Record<WorkoutSchedule['status'], number> = {
    in_progress: 0,
    scheduled: 1,
    completed: 2,
    excused: 3,
    missed: 4,
  };

  const todaysEffective = effectiveSchedules
    .filter((s) => s.date === todayIso)
    .sort((a, b) => {
      const rankDiff = STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status];
      if (rankDiff !== 0) return rankDiff;
      return a.status === 'scheduled' || a.status === 'in_progress'
        ? a.startTime.localeCompare(b.startTime)
        : b.startTime.localeCompare(a.startTime);
    });
  const todaysWorkout = todaysEffective[0];
  const todaysWorkoutRaw = todaysWorkout
    ? schedules.find((s) => s.id === todaysWorkout.id)
    : undefined;

  const upcomingSchedule = [...effectiveSchedules]
    .filter((s) => s.date >= todayIso)
    .sort((a, b) => {
      const aActive = a.status === 'in_progress' || a.status === 'scheduled' ? 0 : 1;
      const bActive = b.status === 'in_progress' || b.status === 'scheduled' ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      const rankDiff = STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status];
      if (aActive === 0 && rankDiff !== 0) return rankDiff;
      return `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`);
    })
    .slice(0, 4);

  const chartData = [...measurements]
    .sort((a, b) => a.measurementDate.localeCompare(b.measurementDate))
    .map((m) => ({
      date: formatDate(m.measurementDate, 'MMM d'),
      weightKg: m.weightKg,
      bmi: m.bmi,
    }));

  const latestFeedback = feedback[0];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome back, ${trainee.name}`}
        subtitle={`Assigned Coach: ${trainee.assignedTrainerName} • Goal: ${FITNESS_GOAL_LABELS[trainee.fitnessGoal]}`}
        actions={
          <div className="flex items-center gap-2">
            <Link to="/measurements">
              <Button variant="outline" size="sm">
                Log Measurement
              </Button>
            </Link>
            <Link to="/workout-logs">
              <Button size="sm" leftIcon={<Dumbbell className="h-4 w-4" />}>
                Log Workout
              </Button>
            </Link>
          </div>
        }
      />

      {isSample && <SampleDataBanner />}

      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Personal Fitness Goal"
          value={FITNESS_GOAL_LABELS[trainee.fitnessGoal]}
          subtitle={trainee.goalSummary || 'Active coaching goal'}
          icon={<Target className="h-5 w-5" />}
          tone="indigo"
        />
        <StatCard
          title="Current Weight"
          value={`${trainee.currentWeightKg} kg`}
          subtitle={`Initial: ${trainee.initialWeightKg} kg`}
          icon={<Scale className="h-5 w-5" />}
          tone="slate"
        />
        <StatCard
          title="Target Weight"
          value={trainee.targetWeightKg ? `${trainee.targetWeightKg} kg` : 'Not set'}
          subtitle={
            trainee.targetWeightKg
              ? `${Math.abs(trainee.currentWeightKg - trainee.targetWeightKg).toFixed(1)} kg to target`
              : 'Focus on performance'
          }
          icon={<CheckCircle2 className="h-5 w-5" />}
          tone="success"
        />
        <StatCard
          title="Workout Completion"
          value={`${completionPct}%`}
          subtitle={`${completedLogs} of ${totalLogs} logged sessions`}
          icon={<Dumbbell className="h-5 w-5" />}
          tone="indigo"
        />
      </div>

      {/* Today's Workout + Upcoming Schedule */}
      <RoleAiAssistantPanel
        role="trainee"
        actorUid={user?.id ?? trainee.id}
        actorName={user?.name ?? trainee.name}
        traineeId={trainee.id}
        traineeName={trainee.name}
        workoutSchedules={effectiveSchedules}
        workoutLogs={logs}
        workoutPlan={workoutPlan}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card
          className="lg:col-span-5"
          title="Today's Workout"
          description={formatDate(todayIso, 'EEEE, MMM d, yyyy')}
        >
          {todaysWorkout ? (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h4 className="text-base font-semibold text-zinc-100">
                    {todaysWorkout.sessionTitle}
                  </h4>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    Plan: {todaysWorkout.workoutPlanName}
                  </p>
                </div>
                <StatusBadge
                  label={SESSION_STATUS_LABELS[todaysWorkout.status]}
                  tone={getStatusTone(todaysWorkout.status)}
                />
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-xs">
                <div>
                  <span className="text-zinc-500">Time Slot</span>
                  <p className="font-medium text-zinc-100 tabular-nums">
                    {formatTimeRange12Hour(todaysWorkout.startTime, todaysWorkout.endTime)}
                  </p>
                </div>
                <div>
                  <span className="text-zinc-500">Location</span>
                  <p className="font-medium text-zinc-100">
                    {todaysWorkout.location || 'Main Floor'}
                  </p>
                </div>
              </div>

              {todaysWorkout.notes && (
                <p className="text-xs text-zinc-300 leading-relaxed">
                  <strong>Coach note:</strong> {todaysWorkout.notes}
                </p>
              )}

              {(todaysWorkout.startedAt ||
                todaysWorkout.completedAt ||
                todaysWorkout.excusedAt) && (
                <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-[11px] text-zinc-400 space-y-0.5 tabular-nums">
                  {todaysWorkout.startedAt && (
                    <p>
                      <strong className="text-zinc-300">Started:</strong>{' '}
                      {formatDateTime(todaysWorkout.startedAt)}
                    </p>
                  )}
                  {todaysWorkout.completedAt && (
                    <p>
                      <strong className="text-zinc-300">Completed:</strong>{' '}
                      {formatDateTime(todaysWorkout.completedAt)}
                    </p>
                  )}
                  {todaysWorkout.excusedAt && (
                    <p>
                      <strong className="text-zinc-300">Excused:</strong>{' '}
                      {formatDateTime(todaysWorkout.excusedAt)}
                      {todaysWorkout.statusTransitionReason
                        ? ` — ${todaysWorkout.statusTransitionReason}`
                        : ''}
                    </p>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {user?.role === 'trainee' && todaysWorkoutRaw && (
                  <TraineeWorkoutActionButton
                    schedule={todaysWorkoutRaw}
                    logs={logs}
                    allSchedules={schedules}
                    nowMs={nowMs}
                    loading={activeActionId === todaysWorkoutRaw.id}
                    onStart={handleStartWorkout}
                    onComplete={handleCompleteWorkout}
                    onExcuse={handleSubmitExcuse}
                  />
                )}
                <Link to="/workout-logs" className="flex-1 min-w-[160px]">
                  <Button variant="outline" size="sm" className="w-full">
                    View / Update Workout Log
                  </Button>
                </Link>
              </div>
            </div>
          ) : (
            <EmptyState
              title="Rest or recovery day"
              description="No structured workout session is scheduled for today."
              icon={<CalendarDays className="h-6 w-6" />}
            />
          )}
        </Card>

        <Card
          className="lg:col-span-7"
          title="Personal Progress Chart (Sample)"
          description="Chronological body weight trend from recorded measurements"
          action={
            <Link to="/progress" className="text-xs font-medium text-red-400 hover:text-red-300">
              Full analytics →
            </Link>
          }
        >
          {chartData.length < 2 ? (
            <EmptyState
              title="Not enough measurements yet"
              description="Record at least two body measurements to visualize your weight trend."
            />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 10, right: 16, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                  <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#a1a1aa' }} />
                  <YAxis
                    domain={['dataMin - 2', 'dataMax + 2']}
                    tick={{ fontSize: 12, fill: '#a1a1aa' }}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#18181b',
                      borderRadius: '0.75rem',
                      borderColor: '#27272a',
                      color: '#fafafa',
                      fontSize: '12px',
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="weightKg"
                    name="Weight (kg)"
                    stroke="#ef4444"
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: '#ef4444' }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      {/* Upcoming Schedule, Recent Measurements, Trainer Feedback & Nutrition */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card
          title="Upcoming Workout Schedule"
          action={
            <Link to="/schedule" className="text-xs font-medium text-red-400 hover:underline">
              Calendar
            </Link>
          }
        >
          {upcomingSchedule.length === 0 ? (
            <EmptyState title="No upcoming sessions" description="Check back with your trainer." />
          ) : (
            <div className="space-y-3">
              {upcomingSchedule.map((item) => {
                const rawItem = schedules.find((s) => s.id === item.id) ?? item;
                return (
                  <div
                    key={item.id}
                    className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-zinc-100">
                          {item.sessionTitle}
                        </p>
                        <p className="text-[11px] text-zinc-400 tabular-nums">
                          {formatDate(item.date)} • {formatTimeRange12Hour(item.startTime, item.endTime)}
                        </p>
                      </div>
                      <StatusBadge
                        label={SESSION_STATUS_LABELS[item.status]}
                        tone={getStatusTone(item.status)}
                      />
                    </div>
                    {user?.role === 'trainee' && (
                      <div className="flex justify-end">
                        <TraineeWorkoutActionButton
                          schedule={rawItem}
                          logs={logs}
                          allSchedules={schedules}
                          nowMs={nowMs}
                          loading={activeActionId === rawItem.id}
                          onStart={handleStartWorkout}
                          onComplete={handleCompleteWorkout}
                          onExcuse={handleSubmitExcuse}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card
          title="Recent Measurements"
          action={
            <Link to="/measurements" className="text-xs font-medium text-red-400 hover:underline">
              History
            </Link>
          }
        >
          {measurements.length === 0 ? (
            <EmptyState title="No measurements" description="Log your first body measurement." />
          ) : (
            <div className="space-y-3">
              {measurements.slice(0, 3).map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950/40 px-3 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-semibold text-zinc-100">{formatDate(m.measurementDate)}</p>
                    <p className="text-zinc-400">
                      Waist {m.waistCm} cm {m.bodyFatPct ? `• ${m.bodyFatPct}% BF` : ''}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold text-red-400 tabular-nums">{m.weightKg} kg</p>
                    <p className="text-[11px] text-zinc-500">BMI {m.bmi}</p>
                  </div>
                </div>
              ))}
              <ProgressBar
                label="Adherence Rate"
                value={completionPct}
                tone="success"
                size="sm"
              />
            </div>
          )}
        </Card>

        <Card
          title="Trainer Feedback & Nutrition"
          action={
            <Link to="/feedback" className="text-xs font-medium text-red-400 hover:underline">
              All feedback
            </Link>
          }
        >
          <div className="space-y-4">
            {latestFeedback ? (
              <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                    <MessageSquareText className="h-3.5 w-3.5 text-red-400" />
                    Latest Coach Note
                  </span>
                  <StatusBadge
                    label={REVIEW_STATUS_LABELS[latestFeedback.reviewStatus]}
                    tone={getStatusTone(latestFeedback.reviewStatus)}
                  />
                </div>
                <p className="text-xs text-zinc-300 leading-relaxed">
                  {latestFeedback.trainerComments || 'Awaiting trainer review.'}
                </p>
              </div>
            ) : (
              <p className="text-xs text-zinc-400">No feedback notes recorded yet.</p>
            )}

            {nutritionPlan ? (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                    <Apple className="h-3.5 w-3.5 text-emerald-400" />
                    {nutritionPlan.name}
                  </span>
                  <Link
                    to="/nutrition-plans"
                    className="text-[11px] font-medium text-emerald-400 hover:underline"
                  >
                    Meals →
                  </Link>
                </div>
                <p className="text-xs text-zinc-300">
                  Target: <strong>{nutritionPlan.dailyCalorieTarget} kcal/day</strong> •{' '}
                  {nutritionPlan.macroSplit.proteinPct}%P / {nutritionPlan.macroSplit.carbsPct}%C /{' '}
                  {nutritionPlan.macroSplit.fatsPct}%F
                </p>
                <div className="space-y-1">
                  {nutritionPlan.meals.slice(0, 2).map((meal) => (
                    <p key={meal.id} className="truncate text-[11px] text-zinc-400">
                      • {MEAL_CATEGORY_LABELS[meal.category]}: {meal.title} ({meal.calories} kcal)
                    </p>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-zinc-400">No nutrition plan assigned yet.</p>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

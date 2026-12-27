import {
  Apple,
  CalendarDays,
  Check,
  CheckCircle2,
  Dumbbell,
  Edit2,
  MessageSquareText,
  Plus,
  Scale,
  Target,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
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
  DatePicker,
  EmptyState,
  ErrorState,
  Input,
  LoadingSkeleton,
  Modal,
  PageHeader,
  ProgressBar,
  SampleDataBanner,
  StatusBadge,
  Textarea,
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
  calculateBmi,
  FITNESS_GOAL_LABELS,
  formatDate,
  formatDateTime,
  formatTimeRange12Hour,
  getTodayIso,
  MEAL_CATEGORY_LABELS,
  REVIEW_STATUS_LABELS,
} from '../../utils/formatters';
import {
  getScheduleDisplayBadge,
  matchesTraineeSchedule,
  resolveEffectiveScheduleStatus,
} from '../../utils/scheduleStatus';

const GLASS_PANEL =
  'rounded-2xl border border-white/10 bg-gradient-to-br from-zinc-900/80 via-zinc-950/80 to-black/85 backdrop-blur-md shadow-[0_0_28px_-14px_rgba(239,68,68,0.25)]';

const STATUS_PRIORITY: Record<WorkoutSchedule['status'], number> = {
  in_progress: 0,
  scheduled: 1,
  completed: 2,
  excused: 3,
  missed: 4,
};

export function TraineeDashboard() {
  const todayIso = getTodayIso();
  const location = useLocation();
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSample, setIsSample] = useState(true);
  const [activeActionId, setActiveActionId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [trainee, setTrainee] = useState<Trainee | null>(null);
  const [schedules, setSchedules] = useState<WorkoutSchedule[]>([]);
  const [logs, setLogs] = useState<WorkoutLog[]>([]);
  const [measurements, setMeasurements] = useState<BodyMeasurement[]>([]);
  const [feedback, setFeedback] = useState<ProgressFeedback[]>([]);
  const [nutritionPlan, setNutritionPlan] = useState<NutritionPlan | null>(null);
  const [nutritionError, setNutritionError] = useState<string | null>(null);
  const [nutritionSyncKey, setNutritionSyncKey] = useState(0);
  const [workoutPlan, setWorkoutPlan] = useState<WorkoutPlan | null>(null);

  // Inline Target Weight editor
  const [editingTarget, setEditingTarget] = useState(false);
  const [targetInput, setTargetInput] = useState('');
  const [savingTarget, setSavingTarget] = useState(false);

  // Quick Log Measurement modal (replaces removed /measurements route for trainees)
  const [measModalOpen, setMeasModalOpen] = useState(false);
  const [measDate, setMeasDate] = useState(todayIso);
  const [measWeight, setMeasWeight] = useState('');
  const [measHeight, setMeasHeight] = useState('');
  const [measWaist, setMeasWaist] = useState('');
  const [measChest, setMeasChest] = useState('');
  const [measHip, setMeasHip] = useState('');
  const [measBodyFat, setMeasBodyFat] = useState('');
  const [measNotes, setMeasNotes] = useState('');
  const [savingMeas, setSavingMeas] = useState(false);

  const targetId = user?.role === 'trainee' ? user.id : 'trainee-1';

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Scroll cleanly to #measurements / #progress / #feedback after load
  useEffect(() => {
    if (loading || !location.hash) return;
    const id = location.hash.replace(/^#/, '');
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [loading, location.hash]);

  const retryNutritionSync = useCallback(async () => {
    setNutritionError(null);
    setNutritionSyncKey((k) => k + 1);
    try {
      const nRes = await nutritionPlanService.list();
      const idSet = new Set<string>(
        [targetId, trainee?.id, trainee?.uid, trainee?.userId].filter(
          (v): v is string => Boolean(v)
        )
      );
      const approvedNutrition = nRes.data.filter(
        (np) => (np.approvalStatus ?? '').trim().toLowerCase() === 'approved'
      );
      setNutritionPlan(
        approvedNutrition.find((np) => np.id === trainee?.currentNutritionPlanId) ??
          approvedNutrition.find((np) => np.assignedTraineeIds.some((id) => idSet.has(id))) ??
          null
      );
      setNutritionError(null);
    } catch (err) {
      setNutritionError(
        err instanceof Error ? err.message : 'Unable to load nutrition plan.'
      );
    }
  }, [targetId, trainee]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    setNutritionError(null);
    try {
      const [tRes, sRes, lRes, mRes, fbRes, wpRes] = await Promise.all([
        traineeService.getById(targetId),
        scheduleService.list(),
        workoutLogService.list(),
        measurementService.list(targetId),
        feedbackService.list(),
        workoutPlanService.list(),
      ]);

      const profile = tRes.data;
      const idSet = new Set<string>(
        [profile.id, profile.uid, profile.userId, targetId].filter((v): v is string => Boolean(v))
      );
      setTrainee(profile);
      setSchedules(
        Array.from(
          new Map(
            sRes.data
              .filter((s) => matchesTraineeSchedule(s, idSet, profile.email))
              .map((s) => [s.id, s])
          ).values()
        )
      );
      setLogs(lRes.data.filter((l) => idSet.has(l.traineeId)));
      setMeasurements(mRes.data);
      setFeedback(fbRes.data.filter((f) => idSet.has(f.traineeId)));
      setWorkoutPlan(
        wpRes.data.find((wp) => wp.id === profile.currentWorkoutPlanId) ??
          wpRes.data.find((wp) => wp.assignedTraineeIds.some((id) => idSet.has(id))) ??
          null
      );
      setIsSample(tRes.isSampleData);

      // Isolate nutrition plan fetch so a listener/rule error never blanks out the dashboard.
      try {
        const nRes = await nutritionPlanService.list();
        const approvedNutrition = nRes.data.filter(
          (np) => (np.approvalStatus ?? '').trim().toLowerCase() === 'approved'
        );
        setNutritionPlan(
          approvedNutrition.find((np) => np.id === profile.currentNutritionPlanId) ??
            approvedNutrition.find((np) => np.assignedTraineeIds.some((id) => idSet.has(id))) ??
            null
        );
        setNutritionError(null);
      } catch (nErr) {
        setNutritionError(
          nErr instanceof Error ? nErr.message : 'Unable to load nutrition plan.'
        );
      }
      setNutritionSyncKey((k) => k + 1);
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
      workoutPlanService.list(),
    ])
      .then(([tRes, sRes, lRes, mRes, fbRes, wpRes]) => {
        if (!active) return;
        const profile = tRes.data;
        const idSet = new Set<string>(
          [profile.id, profile.uid, profile.userId, targetId].filter((v): v is string => Boolean(v))
        );
        setTrainee(profile);
        setSchedules(
          Array.from(
            new Map(
              sRes.data
                .filter((s) => matchesTraineeSchedule(s, idSet, profile.email))
                .map((s) => [s.id, s])
            ).values()
          )
        );
        setLogs(lRes.data.filter((l) => idSet.has(l.traineeId)));
        setMeasurements(mRes.data);
        setFeedback(fbRes.data.filter((f) => idSet.has(f.traineeId)));
        setWorkoutPlan(
          wpRes.data.find((wp) => wp.id === profile.currentWorkoutPlanId) ??
            wpRes.data.find((wp) => wp.assignedTraineeIds.some((id) => idSet.has(id))) ??
            null
        );
        setIsSample(tRes.isSampleData);
        setError(null);

        nutritionPlanService
          .list()
          .then((nRes) => {
            if (!active) return;
            const approvedNutrition = nRes.data.filter(
              (np) => (np.approvalStatus ?? '').trim().toLowerCase() === 'approved'
            );
            setNutritionPlan(
              approvedNutrition.find((np) => np.id === profile.currentNutritionPlanId) ??
                approvedNutrition.find((np) => np.assignedTraineeIds.some((id) => idSet.has(id))) ??
                null
            );
            setNutritionError(null);
          })
          .catch((nErr: unknown) => {
            if (!active) return;
            setNutritionError(
              nErr instanceof Error ? nErr.message : 'Unable to load nutrition plan.'
            );
          });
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

  const traineeIdSet = useMemo(() => {
    const ids = new Set<string>();
    if (targetId) ids.add(targetId);
    if (trainee) {
      ids.add(trainee.id);
      if (trainee.uid) ids.add(trainee.uid);
      if (trainee.userId) ids.add(trainee.userId);
    }
    return ids;
  }, [targetId, trainee]);

  useEffect(() => {
    if (!targetId) return;
    const email = trainee?.email ?? user?.email ?? '';
    return scheduleService.subscribe(
      (next) => {
        const scoped = next.filter((s) => matchesTraineeSchedule(s, traineeIdSet, email));
        setSchedules(Array.from(new Map(scoped.map((s) => [s.id, s])).values()));
      },
      (err) => {
        notify.error('Live workout sync interrupted', err.message);
      }
    );
  }, [targetId, trainee?.email, traineeIdSet, user?.email]);

  useEffect(() => {
    if (!targetId) return;
    const currentPlanId = trainee?.currentWorkoutPlanId;
    return workoutPlanService.subscribe(
      (next) => {
        const assigned = next.filter((wp) =>
          wp.assignedTraineeIds.some((id) => traineeIdSet.has(id))
        );
        setWorkoutPlan(
          assigned.find((wp) => wp.id === currentPlanId) ??
            assigned[0] ??
            next.find((wp) => wp.id === currentPlanId) ??
            null
        );
      },
      (err) => {
        notify.error('Live workout plan sync interrupted', err.message);
      }
    );
  }, [targetId, trainee?.currentWorkoutPlanId, traineeIdSet]);

  useEffect(() => {
    if (!targetId) return;
    const currentNutritionId = trainee?.currentNutritionPlanId;
    const unsubNutrition = nutritionPlanService.subscribe(
      (next) => {
        setNutritionError(null);
        const assigned = next.filter(
          (np) =>
            (np.approvalStatus ?? '').trim().toLowerCase() === 'approved' &&
            np.assignedTraineeIds.some((id) => traineeIdSet.has(id))
        );
        setNutritionPlan(
          assigned.find((np) => np.id === currentNutritionId) ??
            assigned[0] ??
            next.find(
              (np) =>
                (np.approvalStatus ?? '').trim().toLowerCase() === 'approved' &&
                np.id === currentNutritionId
            ) ??
            null
        );
      },
      (err) => {
        setNutritionError(err.message);
      }
    );
    return unsubNutrition;
  }, [nutritionSyncKey, targetId, trainee?.currentNutritionPlanId, traineeIdSet]);

  useEffect(() => {
    if (!targetId) return;
    const unsubLogs = workoutLogService.subscribe(
      (next) => {
        setLogs(next.filter((l) => traineeIdSet.has(l.traineeId)));
      },
      (err) => {
        notify.error('Live workout log sync interrupted', err.message);
      }
    );
    return unsubLogs;
  }, [targetId, traineeIdSet]);

  const effectiveSchedules = useMemo(
    () =>
      schedules.map((s) => {
        const resolved = resolveEffectiveScheduleStatus(s, logs, nowMs, schedules);
        const display = getScheduleDisplayBadge(s, resolved.status, nowMs);
        return {
          ...s,
          status: resolved.status,
          matchingLog: resolved.matchingLog,
          displayLabel: display.label,
          isTimeCompletedNotEnded: display.isTimeCompletedNotEnded,
        };
      }),
    [schedules, logs, nowMs]
  );

  // Synced completion % across BOTH workoutLogs AND finished/missed scheduled sessions (excludes excused).
  const completionStats = useMemo(() => {
    const unmatchedCompleted = effectiveSchedules.filter(
      (s) => !s.matchingLog && s.status === 'completed'
    ).length;
    const unmatchedMissed = effectiveSchedules.filter(
      (s) => !s.matchingLog && s.status === 'missed'
    ).length;
    const completed = logs.filter((l) => l.status === 'completed').length + unmatchedCompleted;
    const missed = logs.filter((l) => l.status === 'missed').length + unmatchedMissed;
    const total = completed + missed;
    const pct = total > 0 ? Math.round((completed / total) * 100) : null;
    return { completed, missed, total, pct };
  }, [effectiveSchedules, logs]);

  const openMeasurementModal = () => {
    const latest = measurements[0];
    setMeasDate(todayIso);
    setMeasWeight(String(trainee?.currentWeightKg ?? latest?.weightKg ?? ''));
    setMeasHeight(String(trainee?.heightCm ?? latest?.heightCm ?? ''));
    setMeasWaist(latest?.waistCm ? String(latest.waistCm) : '');
    setMeasChest(latest?.chestCm ? String(latest.chestCm) : '');
    setMeasHip(latest?.hipCm ? String(latest.hipCm) : '');
    setMeasBodyFat(latest?.bodyFatPct ? String(latest.bodyFatPct) : '');
    setMeasNotes('');
    setMeasModalOpen(true);
  };

  const handleSaveMeasurement = async () => {
    if (!trainee) return;
    const weightKg = Number(measWeight);
    const heightCm = Number(measHeight);
    if (!Number.isFinite(weightKg) || weightKg < 25 || weightKg > 300) {
      notify.error('Enter a valid weight between 25 and 300 kg.');
      return;
    }
    if (!Number.isFinite(heightCm) || heightCm < 100 || heightCm > 250) {
      notify.error('Enter a valid height between 100 and 250 cm.');
      return;
    }
    setSavingMeas(true);
    try {
      const res = await measurementService.create({
        traineeId: trainee.id,
        traineeName: trainee.name,
        recordedById: user?.id ?? trainee.id,
        recordedByName: user?.name ?? trainee.name,
        measurementDate: measDate,
        heightCm,
        weightKg,
        waistCm: Number(measWaist) || 0,
        chestCm: Number(measChest) || 0,
        hipCm: Number(measHip) || 0,
        ...(measBodyFat ? { bodyFatPct: Number(measBodyFat) } : {}),
        ...(measNotes.trim() ? { notes: measNotes.trim() } : {}),
      });
      setMeasurements((prev) =>
        [res.data, ...prev].sort((a, b) => b.measurementDate.localeCompare(a.measurementDate))
      );
      setTrainee((prev) => (prev ? { ...prev, currentWeightKg: weightKg, heightCm } : prev));
      notify.success('Measurement logged', `${weightKg} kg • BMI ${calculateBmi(weightKg, heightCm)}`);
      setMeasModalOpen(false);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to save measurement.');
    } finally {
      setSavingMeas(false);
    }
  };

  const handleSaveTargetWeight = async () => {
    if (!trainee) return;
    const parsed = Number(targetInput);
    if (!Number.isFinite(parsed) || parsed < 30 || parsed > 300) {
      notify.error('Enter a valid target weight between 30 and 300 kg.');
      return;
    }
    setSavingTarget(true);
    try {
      const res = await traineeService.update(trainee.id, { targetWeightKg: parsed });
      setTrainee((prev) =>
        prev ? { ...prev, targetWeightKg: res.data.targetWeightKg ?? parsed } : prev
      );
      setEditingTarget(false);
      notify.success('Target weight updated', `Target set to ${parsed} kg.`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to update target weight.');
    } finally {
      setSavingTarget(false);
    }
  };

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
    });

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
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={openMeasurementModal}
            >
              Log Measurement
            </Button>
            <Link to="/trainee/workouts?tab=logs">
              <Button size="sm" leftIcon={<Dumbbell className="h-4 w-4" />}>
                Log Workout
              </Button>
            </Link>
          </div>
        }
      />

      {isSample && <SampleDataBanner />}

      {/* Summary KPI Row (Glassmorphism) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className={`${GLASS_PANEL} p-5`}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                Personal Fitness Goal
              </p>
              <p className="mt-2 truncate text-xl font-bold text-zinc-50">
                {FITNESS_GOAL_LABELS[trainee.fitnessGoal]}
              </p>
              <p className="mt-1 truncate text-xs text-zinc-400">
                {trainee.goalSummary || 'Active coaching goal'}
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-500/30 bg-red-500/10 text-red-400">
              <Target className="h-5 w-5" />
            </div>
          </div>
        </div>

        <div className={`${GLASS_PANEL} p-5`}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                Current Weight
              </p>
              <p className="mt-2 text-3xl font-bold text-zinc-50 tabular-nums">
                {trainee.currentWeightKg} kg
              </p>
              <p className="mt-1 text-xs text-zinc-400 tabular-nums">
                Initial: {trainee.initialWeightKg} kg
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-700 bg-zinc-800/70 text-zinc-300">
              <Scale className="h-5 w-5" />
            </div>
          </div>
        </div>

        {/* Target Weight with Inline Quick-Set */}
        <div className={`${GLASS_PANEL} p-5`}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                Target Weight
              </p>
              {editingTarget ? (
                <div className="mt-2 flex items-center gap-1.5">
                  <input
                    type="number"
                    min={30}
                    max={300}
                    step="0.1"
                    autoFocus
                    aria-label="Target weight in kg"
                    value={targetInput}
                    onChange={(e) => setTargetInput(e.target.value)}
                    placeholder="kg"
                    className="h-8 w-24 rounded-lg border border-emerald-500/40 bg-zinc-950 px-2.5 text-sm text-zinc-100 focus:border-emerald-400 focus:outline-none tabular-nums"
                  />
                  <button
                    type="button"
                    disabled={savingTarget}
                    onClick={() => void handleSaveTargetWeight()}
                    aria-label="Save target weight"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
                  >
                    <Check className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingTarget(false)}
                    aria-label="Cancel target weight edit"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-700 text-zinc-400 hover:bg-zinc-800 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <>
                  {trainee.targetWeightKg ? (
                    <div className="mt-2 flex items-center gap-2">
                      <p className="text-3xl font-bold text-zinc-50 tabular-nums">
                        {trainee.targetWeightKg} kg
                      </p>
                      <button
                        type="button"
                        aria-label="Edit target weight"
                        onClick={() => {
                          setTargetInput(String(trainee.targetWeightKg ?? ''));
                          setEditingTarget(true);
                        }}
                        className="rounded-md p-1 text-zinc-500 hover:bg-zinc-800 hover:text-emerald-400 cursor-pointer"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setTargetInput(String(trainee.currentWeightKg));
                        setEditingTarget(true);
                      }}
                      className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" /> Set Target Weight
                    </button>
                  )}
                  <p className="mt-1 text-xs text-zinc-400 tabular-nums">
                    {trainee.targetWeightKg
                      ? `${Math.abs(trainee.currentWeightKg - trainee.targetWeightKg).toFixed(1)} kg to target`
                      : 'Click above to set goal'}
                  </p>
                </>
              )}
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
              <CheckCircle2 className="h-5 w-5" />
            </div>
          </div>
        </div>

        {/* Synced Workout Completion % */}
        <div className={`${GLASS_PANEL} p-5`}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                Workout Completion
              </p>
              <p className="mt-2 text-3xl font-bold text-zinc-50 tabular-nums">
                {completionStats.pct !== null ? `${completionStats.pct}%` : '—'}
              </p>
              <p className="mt-1 text-xs text-zinc-400 tabular-nums">
                {completionStats.total > 0
                  ? `${completionStats.completed} of ${completionStats.total} completed / missed`
                  : 'No completed or missed yet'}
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-teal-500/30 bg-teal-500/10 text-teal-400">
              <Dumbbell className="h-5 w-5" />
            </div>
          </div>
        </div>
      </div>

      {/* Trainee Session Coach (AI Brief + Live Local Countdown) */}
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

      {/* Today's Workout + Personal Progress Chart */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className={`${GLASS_PANEL} lg:col-span-5 p-5`}>
          <div className="mb-4 border-b border-white/10 pb-3">
            <h3 className="text-sm font-semibold text-zinc-100">Today&apos;s Workout</h3>
            <p className="text-xs text-zinc-400">{formatDate(todayIso, 'EEEE, MMM d, yyyy')}</p>
          </div>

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
                  label={todaysWorkout.displayLabel}
                  tone={
                    todaysWorkout.isTimeCompletedNotEnded
                      ? 'warning'
                      : getStatusTone(todaysWorkout.status)
                  }
                />
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-xl border border-white/5 bg-white/[0.03] p-3 text-xs">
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
                <div className="rounded-lg border border-white/5 bg-white/[0.03] px-3 py-2 text-[11px] text-zinc-400 space-y-0.5 tabular-nums">
                  {todaysWorkout.startedAt && (
                    <p>
                      <strong className="text-zinc-300">Started:</strong>{' '}
                      {formatDateTime(todaysWorkout.startedAt)}
                    </p>
                  )}
                  {todaysWorkout.completedAt && (
                    <p>
                      <strong className="text-emerald-400">Completed:</strong>{' '}
                      {formatDateTime(todaysWorkout.completedAt)}
                    </p>
                  )}
                  {todaysWorkout.excusedAt && (
                    <p>
                      <strong className="text-amber-400">Excused:</strong>{' '}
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
                <Link to="/trainee/workouts?tab=logs" className="flex-1 min-w-[140px]">
                  <Button variant="outline" size="sm" className="w-full">
                    View Workout Logs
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
        </section>

        <section id="progress" className={`${GLASS_PANEL} lg:col-span-7 p-5 scroll-mt-20`}>
          <div className="mb-4 flex items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                Personal Progress Chart
              </h3>
              <p className="text-xs text-zinc-400">
                Chronological body weight trend from recorded measurements
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={openMeasurementModal}>
              Log Measurement
            </Button>
          </div>

          {chartData.length < 2 ? (
            <EmptyState
              title="Not enough measurements yet"
              description="Log at least two body measurements to chart your weight progression."
              action={
                <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={openMeasurementModal}>
                  Log Measurement
                </Button>
              }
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
                      backgroundColor: '#09090b',
                      borderRadius: '0.75rem',
                      borderColor: 'rgba(255,255,255,0.12)',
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
        </section>
      </div>

      {/* Upcoming Schedule, Recent Measurements & Feedback/Nutrition */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className={`${GLASS_PANEL} p-5`}>
          <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2.5">
            <h3 className="text-sm font-semibold text-zinc-100">Upcoming Workout Schedule</h3>
            <Link to="/schedule" className="text-xs font-medium text-red-400 hover:underline">
              Calendar
            </Link>
          </div>
          {upcomingSchedule.length === 0 ? (
            workoutPlan ? (
              <div className="space-y-2.5 rounded-xl border border-emerald-500/25 bg-emerald-950/15 p-3.5 text-xs">
                <p className="font-semibold text-zinc-100">{workoutPlan.name}</p>
                <p className="text-zinc-400">
                  Assigned plan ({workoutPlan.exercises.length} exercise(s)) — no time slot scheduled yet.
                </p>
                <Link
                  to="/trainee/workouts"
                  className="inline-block font-medium text-red-400 hover:underline"
                >
                  Open Workouts →
                </Link>
              </div>
            ) : (
              <EmptyState title="No upcoming sessions" description="Check back with your trainer." />
            )
          ) : (
            <div className="max-h-96 space-y-3 overflow-y-auto pr-1">
              {upcomingSchedule.map((item) => {
                const rawItem = schedules.find((s) => s.id === item.id) ?? item;
                return (
                  <div
                    key={item.id}
                    className="space-y-2 rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2.5"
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
                        label={item.displayLabel}
                        tone={
                          item.isTimeCompletedNotEnded
                            ? 'warning'
                            : getStatusTone(item.status)
                        }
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
        </section>

        <section id="measurements" className={`${GLASS_PANEL} p-5 scroll-mt-20`}>
          <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2.5">
            <h3 className="text-sm font-semibold text-zinc-100">Recent Measurements</h3>
            <button
              type="button"
              onClick={openMeasurementModal}
              className="text-xs font-medium text-red-400 hover:underline cursor-pointer"
            >
              + Add
            </button>
          </div>
          {measurements.length === 0 ? (
            <EmptyState
              title="No measurements"
              description="Log your first body measurement."
              action={
                <Button size="sm" onClick={openMeasurementModal}>
                  Log Measurement
                </Button>
              }
            />
          ) : (
            <div className="space-y-3">
              {measurements.slice(0, 3).map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2.5 text-xs"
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
                label="Workout Completion Rate"
                value={completionStats.pct ?? 0}
                tone="success"
                size="sm"
              />
            </div>
          )}
        </section>

        <section id="feedback" className={`${GLASS_PANEL} p-5 scroll-mt-20`}>
          <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2.5">
            <h3 className="text-sm font-semibold text-zinc-100">
              Trainer Feedback &amp; Nutrition
            </h3>
            <Link to="/trainee/nutrition" className="text-xs font-medium text-emerald-400 hover:underline">
              Nutrition →
            </Link>
          </div>

          <div className="space-y-4">
            {latestFeedback ? (
              <div className="rounded-xl border border-white/5 bg-white/[0.03] p-3 space-y-1.5">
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

            {nutritionError ? (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-950/25 p-3 text-xs text-amber-200"
              >
                <span className="min-w-0 flex-1">
                  Nutrition sync interrupted: {nutritionError}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void retryNutritionSync()}
                >
                  Retry
                </Button>
              </div>
            ) : nutritionPlan ? (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                    <Apple className="h-3.5 w-3.5 text-emerald-400" />
                    {nutritionPlan.name}
                  </span>
                  <Link
                    to="/trainee/nutrition?tab=logs"
                    className="text-[11px] font-medium text-emerald-400 hover:underline"
                  >
                    Log Meals →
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
        </section>
      </div>

      {/* Inline Quick Log Measurement Modal */}
      <Modal
        isOpen={measModalOpen}
        onClose={() => setMeasModalOpen(false)}
        title="Log Body Measurement"
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setMeasModalOpen(false)}>
              Cancel
            </Button>
            <Button isLoading={savingMeas} onClick={() => void handleSaveMeasurement()}>
              Save Measurement
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <DatePicker
              label="Measurement date"
              value={measDate}
              onChange={(e) => setMeasDate(e.target.value)}
              required
            />
            <Input
              label="Weight (kg)"
              type="number"
              step="0.1"
              value={measWeight}
              onChange={(e) => setMeasWeight(e.target.value)}
              required
            />
            <Input
              label="Height (cm)"
              type="number"
              value={measHeight}
              onChange={(e) => setMeasHeight(e.target.value)}
              required
            />
            <Input
              label="Waist (cm)"
              type="number"
              step="0.1"
              value={measWaist}
              onChange={(e) => setMeasWaist(e.target.value)}
            />
            <Input
              label="Chest (cm)"
              type="number"
              step="0.1"
              value={measChest}
              onChange={(e) => setMeasChest(e.target.value)}
            />
            <Input
              label="Hip (cm)"
              type="number"
              step="0.1"
              value={measHip}
              onChange={(e) => setMeasHip(e.target.value)}
            />
            <Input
              label="Body fat % (optional)"
              type="number"
              step="0.1"
              value={measBodyFat}
              onChange={(e) => setMeasBodyFat(e.target.value)}
            />
          </div>
          <Textarea
            label="Notes (optional)"
            rows={2}
            value={measNotes}
            onChange={(e) => setMeasNotes(e.target.value)}
            placeholder="Morning weigh-in, fasted..."
          />
        </div>
      </Modal>
    </div>
  );
}

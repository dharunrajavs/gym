import {
  Apple,
  ArrowLeft,
  Calendar,
  ClipboardCheck,
  Dumbbell,
  Mail,
  MessageSquareText,
  Phone,
  Plus,
  Ruler,
  ShieldAlert,
  Target,
  User,
} from 'lucide-react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { Resolver } from 'react-hook-form';
import { Link, Navigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Avatar,
  Button,
  Card,
  DatePicker,
  EmptyState,
  ErrorState,
  Input,
  LoadingSkeleton,
  Modal,
  SampleDataBanner,
  Select,
  StatusBadge,
  Tabs,
  Textarea,
  getStatusTone,
  notify,
} from '../../components/ui';
import { useAuth } from '../../context/useAuth';
import {
  feedbackService,
  fitnessGoalService,
  measurementService,
  nutritionPlanService,
  traineeService,
  workoutLogService,
  workoutPlanService,
} from '../../services/apiService';
import type {
  BodyMeasurement,
  FitnessGoal,
  FitnessGoalType,
  NutritionPlan,
  ProgressFeedback,
  Trainee,
  WorkoutLog,
  WorkoutPlan,
} from '../../types';
import {
  APPROVAL_STATUS_LABELS,
  calculateBmi,
  FITNESS_GOAL_LABELS,
  formatDate,
  formatDateTime,
  getTodayIso,
  MEAL_CATEGORY_LABELS,
  REVIEW_STATUS_LABELS,
  WORKOUT_LOG_STATUS_LABELS,
} from '../../utils/formatters';

const goalMilestoneSchema = z.object({
  title: z.string().min(3, 'Milestone title is required.'),
  type: z.enum([
    'fat_loss',
    'muscle_gain',
    'strength',
    'endurance',
    'flexibility',
    'general_fitness',
  ]),
  targetWeightKg: z
    .union([z.coerce.number().min(30).max(300), z.literal(''), z.undefined()])
    .optional(),
  targetBodyFatPct: z
    .union([z.coerce.number().min(3).max(60), z.literal(''), z.undefined()])
    .optional(),
  weeklyWorkoutTarget: z.coerce.number().min(1).max(14),
  targetDate: z.string().min(1, 'Target date is required.'),
  notes: z.string().optional(),
});

type GoalMilestoneValues = z.infer<typeof goalMilestoneSchema>;

export function TraineeDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user, getDashboardHome } = useAuth();
  const isTraineeUnauthorized = Boolean(user?.role === 'trainee' && id && id !== user.id);
  const canManageGoals = user?.role === 'admin' || user?.role === 'trainer';
  const userId = user?.id;
  const userRole = user?.role;
  const [activeTab, setActiveTab] = useState('overview');
  const [loading, setLoading] = useState(() => Boolean(id && !isTraineeUnauthorized));
  const [error, setError] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [isSample, setIsSample] = useState(true);

  const [trainee, setTrainee] = useState<Trainee | null>(null);
  const [workoutPlan, setWorkoutPlan] = useState<WorkoutPlan | null>(null);
  const [nutritionPlan, setNutritionPlan] = useState<NutritionPlan | null>(null);
  const [goals, setGoals] = useState<FitnessGoal[]>([]);
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [logs, setLogs] = useState<WorkoutLog[]>([]);
  const [measurements, setMeasurements] = useState<BodyMeasurement[]>([]);
  const [feedback, setFeedback] = useState<ProgressFeedback[]>([]);

  const goalForm = useForm<GoalMilestoneValues>({
    resolver: zodResolver(goalMilestoneSchema) as Resolver<GoalMilestoneValues>,
    defaultValues: {
      title: '',
      type: 'general_fitness',
      targetWeightKg: '',
      targetBodyFatPct: '',
      weeklyWorkoutTarget: 4,
      targetDate: getTodayIso(),
      notes: '',
    },
  });

  const loadDetail = useCallback(async () => {
    if (!id || isTraineeUnauthorized) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    setAccessDenied(false);
    try {
      const tRes = await traineeService.getById(id);
      const profile = tRes.data;

      if (userRole === 'trainer' && profile.assignedTrainerId !== userId && profile.trainerId !== userId) {
        setAccessDenied(true);
        setTrainee(null);
        return;
      }

      const [wpRes, npRes, gRes, lRes, mRes, fbRes] = await Promise.all([
        workoutPlanService.list(),
        nutritionPlanService.list(),
        fitnessGoalService.list(profile.id),
        workoutLogService.list(),
        measurementService.list(profile.id),
        feedbackService.list(),
      ]);

      const idSet = new Set<string>(
        [profile.id, profile.uid, profile.userId, id].filter((v): v is string => Boolean(v))
      );
      setTrainee(profile);
      setGoals(gRes.data);
      setWorkoutPlan(
        wpRes.data.find((p) => p.id === profile.currentWorkoutPlanId) ??
          wpRes.data.find((p) => p.assignedTraineeIds.some((tid) => idSet.has(tid))) ??
          null
      );
      setNutritionPlan(
        npRes.data.find((p) => p.id === profile.currentNutritionPlanId) ??
          npRes.data.find((p) => p.assignedTraineeIds.some((tid) => idSet.has(tid))) ??
          null
      );
      setLogs(lRes.data.filter((l) => idSet.has(l.traineeId)));
      setMeasurements(mRes.data);
      setFeedback(fbRes.data.filter((f) => idSet.has(f.traineeId)));
      setIsSample(tRes.isSampleData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load trainee profile.');
    } finally {
      setLoading(false);
    }
  }, [id, isTraineeUnauthorized, userId, userRole]);

  useEffect(() => {
    if (!id || isTraineeUnauthorized) return;
    let active = true;
    traineeService
      .getById(id)
      .then(async (tRes) => {
        if (!active) return;
        const profile = tRes.data;
        if (userRole === 'trainer' && profile.assignedTrainerId !== userId && profile.trainerId !== userId) {
          setAccessDenied(true);
          setTrainee(null);
          return;
        }

        const [wpRes, npRes, gRes, lRes, mRes, fbRes] = await Promise.all([
          workoutPlanService.list(),
          nutritionPlanService.list(),
          fitnessGoalService.list(profile.id),
          workoutLogService.list(),
          measurementService.list(profile.id),
          feedbackService.list(),
        ]);
        if (!active) return;

        const idSet = new Set<string>(
          [profile.id, profile.uid, profile.userId, id].filter((v): v is string => Boolean(v))
        );
        setAccessDenied(false);
        setError(null);
        setTrainee(profile);
        setGoals(gRes.data);
        setWorkoutPlan(
          wpRes.data.find((p) => p.id === profile.currentWorkoutPlanId) ??
            wpRes.data.find((p) => p.assignedTraineeIds.some((tid) => idSet.has(tid))) ??
            null
        );
        setNutritionPlan(
          npRes.data.find((p) => p.id === profile.currentNutritionPlanId) ??
            npRes.data.find((p) => p.assignedTraineeIds.some((tid) => idSet.has(tid))) ??
            null
        );
        setLogs(lRes.data.filter((l) => idSet.has(l.traineeId)));
        setMeasurements(mRes.data);
        setFeedback(fbRes.data.filter((f) => idSet.has(f.traineeId)));
        setIsSample(tRes.isSampleData);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load trainee profile.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, isTraineeUnauthorized, userId, userRole]);

  useEffect(() => {
    if (!trainee || accessDenied || isTraineeUnauthorized) return;
    const idSet = new Set<string>(
      [trainee.id, trainee.uid, trainee.userId, id].filter((v): v is string => Boolean(v))
    );
    const unsubWp = workoutPlanService.subscribe(
      (next) => {
        setWorkoutPlan(
          next.find((p) => p.id === trainee.currentWorkoutPlanId) ??
            next.find((p) => p.assignedTraineeIds.some((tid) => idSet.has(tid))) ??
            null
        );
      },
      (err) => notify.error('Live workout plan sync interrupted', err.message)
    );
    const unsubNp = nutritionPlanService.subscribe(
      (next) => {
        setNutritionPlan(
          next.find((p) => p.id === trainee.currentNutritionPlanId) ??
            next.find((p) => p.assignedTraineeIds.some((tid) => idSet.has(tid))) ??
            null
        );
      },
      (err) => notify.error('Live nutrition plan sync interrupted', err.message)
    );
    const unsubLogs = workoutLogService.subscribe(
      (next) => setLogs(next.filter((l) => idSet.has(l.traineeId))),
      (err) => notify.error('Live workout log sync interrupted', err.message)
    );
    return () => {
      unsubWp();
      unsubNp();
      unsubLogs();
    };
  }, [accessDenied, id, isTraineeUnauthorized, trainee]);

  if (isTraineeUnauthorized && user) {
    return <Navigate to={`/trainees/${user.id}`} replace />;
  }

  if (loading) return <LoadingSkeleton variant="detail" />;
  if (accessDenied) {
    return (
      <div className="space-y-4">
        <Link to={user?.role === 'trainee' ? getDashboardHome(user.role) : '/trainees'}>
          <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-4 w-4" />}>
            {user?.role === 'trainee' ? 'Back to Dashboard' : 'Back to Trainees'}
          </Button>
        </Link>
        <div className="flex flex-col items-center justify-center rounded-xl border border-red-500/30 bg-red-950/25 px-6 py-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-500/20 text-red-400">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h2 className="mt-3.5 text-base font-semibold text-zinc-100">Access Restricted</h2>
          <p className="mt-1 max-w-md text-sm text-zinc-400">
            You can only view profiles of trainees directly assigned to you.
          </p>
        </div>
      </div>
    );
  }
  if (error || !trainee) {
    return (
      <div className="space-y-4">
        <Link to={user?.role === 'trainee' ? getDashboardHome(user.role) : '/trainees'}>
          <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-4 w-4" />}>
            {user?.role === 'trainee' ? 'Back to Dashboard' : 'Back to Trainees'}
          </Button>
        </Link>
        <ErrorState message={error ?? 'Trainee not found.'} onRetry={() => void loadDetail()} />
      </div>
    );
  }

  const bmi = calculateBmi(trainee.currentWeightKg, trainee.heightCm);
  const weightDelta = Number((trainee.currentWeightKg - trainee.initialWeightKg).toFixed(1));
  const chartData = [...measurements]
    .sort((a, b) => a.measurementDate.localeCompare(b.measurementDate))
    .map((m) => ({
      date: formatDate(m.measurementDate, 'MMM d'),
      weightKg: m.weightKg,
      waistCm: m.waistCm,
    }));

  const tabItems = [
    { id: 'overview', label: 'Personal & Goals', icon: <User className="h-4 w-4" /> },
    { id: 'plans', label: 'Workout & Nutrition', icon: <Dumbbell className="h-4 w-4" /> },
    {
      id: 'workouts',
      label: 'Workout History',
      icon: <ClipboardCheck className="h-4 w-4" />,
      badge: logs.length,
    },
    {
      id: 'measurements',
      label: 'Measurements & Progress',
      icon: <Ruler className="h-4 w-4" />,
      badge: measurements.length,
    },
    {
      id: 'feedback',
      label: 'Feedback & Follow-Ups',
      icon: <MessageSquareText className="h-4 w-4" />,
      badge: feedback.length,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Link to={user?.role === 'trainee' ? getDashboardHome(user.role) : '/trainees'}>
          <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-4 w-4" />}>
            {user?.role === 'trainee' ? 'Back to Dashboard' : 'Back to Trainees'}
          </Button>
        </Link>
      </div>

      {isSample && <SampleDataBanner />}

      {/* Profile Header Card */}
      <Card>
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <Avatar name={trainee.name} src={trainee.avatarUrl} size="xl" />
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-xl font-bold text-zinc-50">{trainee.name}</h1>
                <StatusBadge
                  label={trainee.status === 'active' ? 'Active' : 'Inactive'}
                  tone={getStatusTone(trainee.status)}
                />
                <StatusBadge
                  label={FITNESS_GOAL_LABELS[trainee.fitnessGoal]}
                  tone="indigo"
                  dot={false}
                />
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400">
                <span className="inline-flex items-center gap-1">
                  <Mail className="h-3.5 w-3.5" /> {trainee.email}
                </span>
                {trainee.phone && (
                  <span className="inline-flex items-center gap-1">
                    <Phone className="h-3.5 w-3.5" /> {trainee.phone}
                  </span>
                )}
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5" /> Started {formatDate(trainee.startDate)}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4 rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3 text-center">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-zinc-500">Current</p>
              <p className="text-base font-bold text-zinc-100 tabular-nums">
                {trainee.currentWeightKg} kg
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-zinc-500">Target</p>
              <p className="text-base font-bold text-red-400 tabular-nums">
                {trainee.targetWeightKg ? `${trainee.targetWeightKg} kg` : '—'}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-zinc-500">BMI</p>
              <p className="text-base font-bold text-zinc-100 tabular-nums">{bmi}</p>
            </div>
          </div>
        </div>
      </Card>

      {/* Tabs Navigation */}
      <Tabs items={tabItems} activeTab={activeTab} onChange={setActiveTab} />

      {/* Tab 1: Overview */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card title="Personal Information">
            <dl className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-xs text-zinc-500">Assigned Trainer</dt>
                <dd className="mt-0.5 font-medium text-zinc-100">{trainee.assignedTrainerName}</dd>
              </div>
              <div>
                <dt className="text-xs text-zinc-500">Date of Birth</dt>
                <dd className="mt-0.5 font-medium text-zinc-100">
                  {formatDate(trainee.dateOfBirth)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-zinc-500">Gender</dt>
                <dd className="mt-0.5 font-medium capitalize text-zinc-100">
                  {trainee.gender.replace(/_/g, ' ')}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-zinc-500">Height</dt>
                <dd className="mt-0.5 font-medium text-zinc-100">{trainee.heightCm} cm</dd>
              </div>
              <div>
                <dt className="text-xs text-zinc-500">Initial Weight</dt>
                <dd className="mt-0.5 font-medium text-zinc-100">{trainee.initialWeightKg} kg</dd>
              </div>
              <div>
                <dt className="text-xs text-zinc-500">Net Change</dt>
                <dd
                  className={`mt-0.5 font-semibold ${
                    weightDelta < 0 ? 'text-emerald-400' : 'text-red-400'
                  }`}
                >
                  {weightDelta > 0 ? `+${weightDelta}` : weightDelta} kg
                </dd>
              </div>
            </dl>
          </Card>

          <Card
            title="Fitness Goal & Milestones"
            action={
              canManageGoals ? (
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<Plus className="h-3.5 w-3.5" />}
                  onClick={() => {
                    goalForm.reset({
                      title: '',
                      type: trainee.fitnessGoal,
                      targetWeightKg: trainee.targetWeightKg ?? '',
                      targetBodyFatPct: '',
                      weeklyWorkoutTarget: 4,
                      targetDate: getTodayIso(),
                      notes: '',
                    });
                    setGoalModalOpen(true);
                  }}
                >
                  Add Milestone
                </Button>
              ) : undefined
            }
          >
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-xl border border-red-500/25 bg-red-950/25 p-4">
                <Target className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
                <div>
                  <p className="text-sm font-semibold text-red-200">
                    {FITNESS_GOAL_LABELS[trainee.fitnessGoal]}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-300">
                    {trainee.goalSummary || 'Structured coaching objective.'}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg border border-zinc-800 bg-zinc-950/50 p-3">
                  <span className="text-zinc-500">Active Workout Plan</span>
                  <p className="mt-0.5 font-semibold text-zinc-100">
                    {workoutPlan ? workoutPlan.name : 'Not assigned'}
                  </p>
                </div>
                <div className="rounded-lg border border-zinc-800 bg-zinc-950/50 p-3">
                  <span className="text-zinc-500">Active Nutrition Plan</span>
                  <p className="mt-0.5 font-semibold text-zinc-100">
                    {nutritionPlan ? nutritionPlan.name : 'Not assigned'}
                  </p>
                </div>
              </div>
              {goals.length > 0 && (
                <div className="space-y-2 border-t border-zinc-800 pt-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Tracked Goal Milestones ({goals.length})
                  </p>
                  {goals.map((g) => (
                    <div
                      key={g.id}
                      className="rounded-lg border border-zinc-800 bg-zinc-950/50 p-3 text-xs space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-zinc-100">{g.title}</span>
                        <StatusBadge
                          label={FITNESS_GOAL_LABELS[g.type]}
                          tone="indigo"
                          dot={false}
                        />
                      </div>
                      <p className="text-zinc-400">
                        Target Date: {formatDate(g.targetDate)} • {g.weeklyWorkoutTarget}{' '}
                        workouts/wk
                        {typeof g.targetWeightKg === 'number'
                          ? ` • Target ${g.targetWeightKg} kg`
                          : ''}
                        {typeof g.targetBodyFatPct === 'number'
                          ? ` • ${g.targetBodyFatPct}% BF`
                          : ''}
                      </p>
                      {g.notes && <p className="text-zinc-300">{g.notes}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>
        </div>
      )}

      {/* Tab 2: Workout & Nutrition Plans */}
      {activeTab === 'plans' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card
            title="Current Workout Plan"
            action={
              workoutPlan && (
                <StatusBadge
                  label={APPROVAL_STATUS_LABELS[workoutPlan.approvalStatus]}
                  tone={getStatusTone(workoutPlan.approvalStatus)}
                />
              )
            }
          >
            {workoutPlan ? (
              <div className="space-y-4">
                <div>
                  <h4 className="text-sm font-semibold text-zinc-100">{workoutPlan.name}</h4>
                  <p className="mt-1 text-xs text-zinc-400">{workoutPlan.description}</p>
                  <p className="mt-2 text-xs text-zinc-400">
                    Duration: {workoutPlan.durationWeeks} weeks ({formatDate(workoutPlan.startDate)} –{' '}
                    {formatDate(workoutPlan.endDate)})
                  </p>
                </div>
                <div className="divide-y divide-zinc-800 rounded-lg border border-zinc-800">
                  {workoutPlan.exercises.map((ex) => (
                    <div key={ex.id} className="flex items-center justify-between px-3 py-2.5 text-xs">
                      <div>
                        <p className="font-semibold text-zinc-100">{ex.name}</p>
                        <p className="text-zinc-500">{ex.muscleGroup}</p>
                      </div>
                      <span className="font-medium text-red-400 tabular-nums">
                        {ex.sets} × {ex.reps} • {ex.restSeconds}s rest
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <EmptyState
                title="No workout plan assigned"
                description="Assign a workout plan from the Workout Plans page."
                icon={<Dumbbell className="h-6 w-6" />}
              />
            )}
          </Card>

          <Card
            title="Current Nutrition Plan"
            action={
              nutritionPlan && (
                <StatusBadge
                  label={APPROVAL_STATUS_LABELS[nutritionPlan.approvalStatus]}
                  tone={getStatusTone(nutritionPlan.approvalStatus)}
                />
              )
            }
          >
            {nutritionPlan ? (
              <div className="space-y-4">
                <div>
                  <h4 className="text-sm font-semibold text-zinc-100">{nutritionPlan.name}</h4>
                  <p className="mt-1 text-xs text-zinc-400">{nutritionPlan.description}</p>
                  <p className="mt-2 text-xs text-zinc-300">
                    Daily Target: <strong>{nutritionPlan.dailyCalorieTarget} kcal</strong> •{' '}
                    {nutritionPlan.macroSplit.proteinPct}%P / {nutritionPlan.macroSplit.carbsPct}%C /{' '}
                    {nutritionPlan.macroSplit.fatsPct}%F
                  </p>
                </div>
                <div className="space-y-2">
                  {nutritionPlan.meals.map((meal) => (
                    <div
                      key={meal.id}
                      className="rounded-lg border border-zinc-800 bg-zinc-950/50 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between font-semibold text-zinc-100">
                        <span>
                          {MEAL_CATEGORY_LABELS[meal.category]} — {meal.title}
                        </span>
                        <span className="text-emerald-400">{meal.calories} kcal</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-zinc-400">
                        {meal.timeSlot} • {meal.proteinGrams}g P / {meal.carbsGrams}g C /{' '}
                        {meal.fatsGrams}g F
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <EmptyState
                title="No nutrition plan assigned"
                description="Assign an approved nutrition schedule from Nutrition Plans."
                icon={<Apple className="h-6 w-6" />}
              />
            )}
          </Card>
        </div>
      )}

      {/* Tab 3: Workout History */}
      {activeTab === 'workouts' && (
        <Card title="Workout Completion History">
          {logs.length === 0 ? (
            <EmptyState
              title="No workout logs yet"
              description="Logged workouts for this trainee will appear here."
            />
          ) : (
            <div className="space-y-3">
              {logs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-xl border border-zinc-800 bg-zinc-950/40 p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-zinc-100">
                        {formatDate(log.workoutDate)} — {log.workoutPlanName}
                      </p>
                      <p className="text-xs text-zinc-400">
                        Duration: {log.durationMinutes} mins{' '}
                        {log.perceivedExertion ? `• RPE ${log.perceivedExertion}/10` : ''}
                      </p>
                    </div>
                    <StatusBadge
                      label={WORKOUT_LOG_STATUS_LABELS[log.status]}
                      tone={getStatusTone(log.status)}
                    />
                  </div>
                  {log.trainerNotes && (
                    <p className="text-xs text-zinc-300">
                      <strong>Trainer note:</strong> {log.trainerNotes}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Tab 4: Measurements & Progress Charts */}
      {activeTab === 'measurements' && (
        <div className="space-y-6">
          <Card title={isSample ? 'Weight & Waist Progress (Sample)' : 'Weight & Waist Progress'}>
            {chartData.length < 2 ? (
              <EmptyState
                title="Insufficient history for trend line"
                description="At least two body measurement entries are required."
              />
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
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
                    <Line
                      type="monotone"
                      dataKey="weightKg"
                      name="Weight (kg)"
                      stroke="#ef4444"
                      strokeWidth={2}
                    />
                    <Line
                      type="monotone"
                      dataKey="waistCm"
                      name="Waist (cm)"
                      stroke="#10b981"
                      strokeWidth={2}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          <Card title="Measurement History">
            {measurements.length === 0 ? (
              <EmptyState
                title="No body measurements recorded"
                description="Log weight, BMI, and circumference metrics from the Measurements page."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-zinc-800 text-zinc-400">
                      <th className="py-2.5 pr-4">Date</th>
                      <th className="py-2.5 pr-4">Weight</th>
                      <th className="py-2.5 pr-4">BMI</th>
                      <th className="py-2.5 pr-4">Waist</th>
                      <th className="py-2.5 pr-4">Chest</th>
                      <th className="py-2.5 pr-4">Hip</th>
                      <th className="py-2.5 pr-4">Body Fat</th>
                      <th className="py-2.5">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {measurements.map((m) => (
                      <tr key={m.id}>
                        <td className="py-2.5 pr-4 font-medium text-zinc-100">
                          {formatDate(m.measurementDate)}
                        </td>
                        <td className="py-2.5 pr-4 tabular-nums">{m.weightKg} kg</td>
                        <td className="py-2.5 pr-4 tabular-nums">{m.bmi}</td>
                        <td className="py-2.5 pr-4 tabular-nums">{m.waistCm} cm</td>
                        <td className="py-2.5 pr-4 tabular-nums">{m.chestCm} cm</td>
                        <td className="py-2.5 pr-4 tabular-nums">{m.hipCm} cm</td>
                        <td className="py-2.5 pr-4 tabular-nums">
                          {m.bodyFatPct ? `${m.bodyFatPct}%` : '—'}
                        </td>
                        <td className="py-2.5 text-zinc-400">{m.notes || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Tab 5: Feedback & Follow-Ups */}
      {activeTab === 'feedback' && (
        <Card title="Feedback & Follow-Up Timeline">
          {feedback.length === 0 ? (
            <EmptyState
              title="No feedback records"
              description="Feedback check-ins and trainer review actions will appear here."
            />
          ) : (
            <div className="space-y-4">
              {feedback.map((fb) => (
                <div
                  key={fb.id}
                  className="rounded-xl border border-zinc-800 bg-zinc-950/40 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-zinc-400">
                      Submitted {formatDateTime(fb.submittedAt)} • Follow-up:{' '}
                      <strong className="text-zinc-200">{formatDate(fb.followUpDate)}</strong>
                    </span>
                    <StatusBadge
                      label={REVIEW_STATUS_LABELS[fb.reviewStatus]}
                      tone={getStatusTone(fb.reviewStatus)}
                    />
                  </div>
                  <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-3 text-xs text-zinc-300">
                    <p className="font-semibold text-zinc-100 mb-1">Trainee Check-In:</p>
                    <p>{fb.traineeFeedback}</p>
                  </div>
                  {fb.trainerComments && (
                    <div className="rounded-lg border border-red-500/25 bg-red-950/25 p-3 text-xs text-red-100">
                      <p className="font-semibold text-red-300 mb-1">Trainer Comments ({fb.trainerName}):</p>
                      <p>{fb.trainerComments}</p>
                    </div>
                  )}
                  <div className="border-t border-zinc-800 pt-2.5 space-y-1.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      Follow-Up History
                    </p>
                    {fb.followUpHistory.map((step) => (
                      <p key={step.id} className="text-xs text-zinc-300">
                        • <strong className="text-zinc-100">{step.performedBy}</strong>: {step.actionTaken}{' '}
                        <span className="text-zinc-500">({formatDateTime(step.recordedAt)})</span>
                      </p>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
      {/* Add Milestone Goal Modal */}
      <Modal
        isOpen={goalModalOpen}
        onClose={() => setGoalModalOpen(false)}
        title={`Add Fitness Milestone — ${trainee.name}`}
        description="Define measurable body composition and weekly workout targets."
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setGoalModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="milestone-goal-form"
              isLoading={goalForm.formState.isSubmitting}
            >
              Save Milestone
            </Button>
          </>
        }
      >
        <form
          id="milestone-goal-form"
          onSubmit={(e) =>
            void goalForm.handleSubmit(async (values) => {
              try {
                const res = await fitnessGoalService.create({
                  traineeId: trainee.id,
                  trainerId: trainee.assignedTrainerId,
                  type: values.type as FitnessGoalType,
                  title: values.title,
                  targetWeightKg:
                    values.targetWeightKg === '' || values.targetWeightKg === undefined
                      ? undefined
                      : Number(values.targetWeightKg),
                  targetBodyFatPct:
                    values.targetBodyFatPct === '' || values.targetBodyFatPct === undefined
                      ? undefined
                      : Number(values.targetBodyFatPct),
                  weeklyWorkoutTarget: Number(values.weeklyWorkoutTarget),
                  targetDate: values.targetDate,
                  notes: values.notes || undefined,
                });
                setGoals((prev) => [res.data, ...prev]);
                notify.success('Milestone goal added', values.title);
                setGoalModalOpen(false);
              } catch (err) {
                notify.error(
                  err instanceof Error ? err.message : 'Unable to save fitness goal.'
                );
              }
            })(e)
          }
          className="space-y-4"
        >
          <Input
            label="Milestone Title"
            required
            placeholder="e.g. Reach 76 kg with 4 sessions/week"
            error={goalForm.formState.errors.title?.message}
            {...goalForm.register('title')}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Goal Category"
              required
              options={Object.entries(FITNESS_GOAL_LABELS).map(([value, label]) => ({
                value,
                label,
              }))}
              {...goalForm.register('type')}
            />
            <DatePicker
              label="Target Date"
              required
              error={goalForm.formState.errors.targetDate?.message}
              {...goalForm.register('targetDate')}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Input
              label="Target Weight (kg)"
              type="number"
              step="0.1"
              {...goalForm.register('targetWeightKg')}
            />
            <Input
              label="Target Body Fat %"
              type="number"
              step="0.1"
              {...goalForm.register('targetBodyFatPct')}
            />
            <Input
              label="Workouts / Week"
              type="number"
              required
              error={goalForm.formState.errors.weeklyWorkoutTarget?.message}
              {...goalForm.register('weeklyWorkoutTarget')}
            />
          </div>
          <Textarea
            label="Coaching Notes"
            rows={2}
            placeholder="Checkpoints, dietary targets, or conditioning cues..."
            {...goalForm.register('notes')}
          />
        </form>
      </Modal>
    </div>
  );
}

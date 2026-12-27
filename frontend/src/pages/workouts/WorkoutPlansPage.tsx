import { zodResolver } from '@hookform/resolvers/zod';
import {
  CheckCircle2,
  ClipboardCheck,
  Dumbbell,
  Edit2,
  Eye,
  History,
  LayoutGrid,
  List,
  Plus,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import type { Resolver } from 'react-hook-form';
import { useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import {
  Button,
  Card,
  DataTable,
  DatePicker,
  EmptyState,
  ErrorState,
  FilterDropdown,
  Input,
  LoadingSkeleton,
  Modal,
  PageHeader,
  SampleDataBanner,
  SearchBar,
  Select,
  StatusBadge,
  Tabs,
  Textarea,
  TraineeWorkoutActionButton,
  getStatusTone,
  notify,
} from '../../components/ui';
import type { DataTableColumn } from '../../components/ui';
import { WorkoutLogsPage } from '../logs/WorkoutLogsPage';
import { useAuth } from '../../context/useAuth';
import {
  scheduleService,
  traineeService,
  workoutLogService,
  workoutPlanService,
} from '../../services/apiService';
import type {
  ApprovalStatus,
  FitnessGoalType,
  Trainee,
  WorkoutLog,
  WorkoutPlan,
  WorkoutSchedule,
} from '../../types';
import {
  addDaysIso,
  APPROVAL_STATUS_LABELS,
  FITNESS_GOAL_LABELS,
  formatDate,
  formatDateTime,
  formatTimeRange12Hour,
  getTodayIso,
} from '../../utils/formatters';
import {
  getScheduleDisplayBadge,
  matchesTraineeProfile,
  matchesTraineeSchedule,
  normalizeTraineeEmail,
  resolveEffectiveScheduleStatus,
} from '../../utils/scheduleStatus';

const exerciseSchema = z.object({
  id: z.string(),
  name: z.string().min(2, 'Exercise name required'),
  muscleGroup: z.string().min(2, 'Muscle group required'),
  sets: z.coerce.number().min(1).max(20),
  reps: z.string().min(1, 'Reps required'),
  restSeconds: z.coerce.number().min(0).max(600),
  notes: z.string().optional(),
});

const workoutPlanSchema = z.object({
  name: z.string().min(3, 'Plan name must be at least 3 characters.'),
  description: z.string().min(10, 'Provide a brief program description.'),
  fitnessGoal: z.enum([
    'fat_loss',
    'muscle_gain',
    'strength',
    'endurance',
    'flexibility',
    'general_fitness',
  ]),
  durationWeeks: z.coerce.number().min(1).max(52),
  startDate: z.string().min(1, 'Start date required'),
  endDate: z.string().min(1, 'End date required'),
  notes: z.string().optional(),
  approvalStatus: z.enum(['draft', 'pending_review', 'approved', 'revision_requested']),
  exercises: z.array(exerciseSchema).min(1, 'Add at least one exercise.'),
});

type WorkoutPlanFormValues = z.infer<typeof workoutPlanSchema>;

export function WorkoutPlansPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const showLogsTab = user?.role === 'trainer' || user?.role === 'trainee';
  const activeTab = showLogsTab && searchParams.get('tab') === 'logs' ? 'logs' : 'plans';
  const setActiveTab = (tab: string) => {
    setSearchParams(tab === 'logs' ? { tab: 'logs' } : {}, { replace: true });
  };
  const canEdit = user?.role === 'admin' || user?.role === 'trainer';
  const canApprove = user?.role === 'admin';
  const canModifyPlan = (plan: WorkoutPlan) =>
    user?.role === 'admin' ||
    (user?.role === 'trainer' && (!plan.createdById || plan.createdById === user.id));

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSample, setIsSample] = useState(true);

  const [plans, setPlans] = useState<WorkoutPlan[]>([]);
  const [trainees, setTrainees] = useState<Trainee[]>([]);
  const [mySchedules, setMySchedules] = useState<WorkoutSchedule[]>([]);
  const [myLogs, setMyLogs] = useState<WorkoutLog[]>([]);
  const [activeActionId, setActiveActionId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [search, setSearch] = useState('');
  const [goalFilter, setGoalFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<WorkoutPlan | null>(null);
  const [detailPlan, setDetailPlan] = useState<WorkoutPlan | null>(null);
  const [historyPlan, setHistoryPlan] = useState<WorkoutPlan | null>(null);
  const [assignPlan, setAssignPlan] = useState<WorkoutPlan | null>(null);
  const [selectedTraineeIds, setSelectedTraineeIds] = useState<string[]>([]);
  const [assignSaving, setAssignSaving] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<WorkoutPlanFormValues>({
    resolver: zodResolver(workoutPlanSchema) as Resolver<WorkoutPlanFormValues>,
  });

  const { fields, append, remove } = useFieldArray({
    control,
    name: 'exercises',
  });

  const userId = user?.id;
  const userEmail = normalizeTraineeEmail(user?.email);
  const userRole = user?.role;

  const myTraineeIdSet = useMemo(() => {
    const ids = new Set<string>();
    if (userId) ids.add(userId);
    if (userRole === 'trainee') {
      for (const t of trainees) {
        if (matchesTraineeProfile(t, userId, userEmail)) {
          ids.add(t.id);
          if (t.uid) ids.add(t.uid);
          if (t.userId) ids.add(t.userId);
        }
      }
    }
    return ids;
  }, [trainees, userEmail, userId, userRole]);

  const scopeTraineeViews = useCallback(
    (
      loadedPlans: WorkoutPlan[],
      loadedTrainees: Trainee[],
      loadedSchedules: WorkoutSchedule[]
    ) => {
      if (userRole !== 'trainee' || !userId) {
        return {
          visiblePlans: loadedPlans,
          visibleSchedules: [] as WorkoutSchedule[],
        };
      }
      const matchedProfile = loadedTrainees.find((t) =>
        matchesTraineeProfile(t, userId, userEmail)
      );
      const ids = new Set<string>(
        [userId, matchedProfile?.id, matchedProfile?.uid, matchedProfile?.userId].filter(
          (v): v is string => Boolean(v)
        )
      );
      const visiblePlans = loadedPlans.filter(
        (p) =>
          p.id === matchedProfile?.currentWorkoutPlanId ||
          p.assignedTraineeIds.some((id) => ids.has(id))
      );
      const todayIso = getTodayIso();
      const visibleSchedules = Array.from(
        new Map(
          loadedSchedules
            .filter((s) => matchesTraineeSchedule(s, ids, userEmail || matchedProfile?.email))
            .map((s) => [s.id, s])
        ).values()
      ).sort((a, b) => {
        const aUp = a.date >= todayIso && (a.status === 'scheduled' || a.status === 'in_progress') ? 0 : 1;
        const bUp = b.date >= todayIso && (b.status === 'scheduled' || b.status === 'in_progress') ? 0 : 1;
        if (aUp !== bUp) return aUp - bUp;
        if (aUp === 0) return `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`);
        return `${b.date} ${b.startTime}`.localeCompare(`${a.date} ${a.startTime}`);
      });
      return { visiblePlans, visibleSchedules };
    },
    [userEmail, userId, userRole]
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [wpRes, tRes, sRes, lRes] = await Promise.all([
        workoutPlanService.list(),
        traineeService.list(),
        userRole === 'trainee' ? scheduleService.list() : Promise.resolve({ data: [] as WorkoutSchedule[] }),
        userRole === 'trainee' ? workoutLogService.list() : Promise.resolve({ data: [] as WorkoutLog[] }),
      ]);
      const { visiblePlans, visibleSchedules } = scopeTraineeViews(
        wpRes.data,
        tRes.data,
        sRes.data
      );
      setPlans(visiblePlans);
      setTrainees(tRes.data);
      setMySchedules(visibleSchedules);
      setMyLogs(userRole === 'trainee' ? lRes.data : []);
      setIsSample(wpRes.isSampleData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load workout plans.');
    } finally {
      setLoading(false);
    }
  }, [scopeTraineeViews, userRole]);

  useEffect(() => {
    let active = true;
    Promise.all([
      workoutPlanService.list(),
      traineeService.list(),
      userRole === 'trainee' ? scheduleService.list() : Promise.resolve({ data: [] as WorkoutSchedule[] }),
      userRole === 'trainee' ? workoutLogService.list() : Promise.resolve({ data: [] as WorkoutLog[] }),
    ])
      .then(([wpRes, tRes, sRes, lRes]) => {
        if (!active) return;
        const { visiblePlans, visibleSchedules } = scopeTraineeViews(
          wpRes.data,
          tRes.data,
          sRes.data
        );
        setPlans(visiblePlans);
        setTrainees(tRes.data);
        setMySchedules(visibleSchedules);
        setMyLogs(userRole === 'trainee' ? lRes.data : []);
        setIsSample(wpRes.isSampleData);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load workout plans.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [scopeTraineeViews, userRole]);

  useEffect(() => {
    if (userRole !== 'trainee' || !userId) return;
    const todayIso = getTodayIso();
    return scheduleService.subscribe(
      (next) => {
        setMySchedules(
          Array.from(
            new Map(
              next
                .filter((s) => matchesTraineeSchedule(s, myTraineeIdSet, userEmail))
                .map((s) => [s.id, s])
            ).values()
          ).sort((a, b) => {
            const aUp = a.date >= todayIso && (a.status === 'scheduled' || a.status === 'in_progress') ? 0 : 1;
            const bUp = b.date >= todayIso && (b.status === 'scheduled' || b.status === 'in_progress') ? 0 : 1;
            if (aUp !== bUp) return aUp - bUp;
            if (aUp === 0) return `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`);
            return `${b.date} ${b.startTime}`.localeCompare(`${a.date} ${a.startTime}`);
          })
        );
      },
      (err) => {
        notify.error('Live workout sync interrupted', err.message);
      }
    );
  }, [myTraineeIdSet, userEmail, userId, userRole]);

  const matchedCurrentPlanId = useMemo(() => {
    if (userRole !== 'trainee' || !userId) return undefined;
    return trainees.find((t) => matchesTraineeProfile(t, userId, userEmail))?.currentWorkoutPlanId;
  }, [trainees, userEmail, userId, userRole]);

  useEffect(() => {
    if (userRole !== 'trainee' || !userId) return;
    return workoutPlanService.subscribe(
      (next) => {
        setPlans(
          next.filter(
            (p) =>
              p.id === matchedCurrentPlanId ||
              p.assignedTraineeIds.some((id) => myTraineeIdSet.has(id))
          )
        );
      },
      (err) => {
        notify.error('Live workout plan sync interrupted', err.message);
      }
    );
  }, [matchedCurrentPlanId, myTraineeIdSet, userId, userRole]);

  const handleStartWorkout = async (schedule: WorkoutSchedule) => {
    setActiveActionId(schedule.id);
    try {
      const res = await scheduleService.startWorkout(schedule.id, myLogs, mySchedules);
      setMySchedules((prev) => prev.map((s) => (s.id === res.data.id ? res.data : s)));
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
      const res = await scheduleService.completeWorkout(schedule.id, myLogs, mySchedules);
      setMySchedules((prev) => prev.map((s) => (s.id === res.data.id ? res.data : s)));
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
      const res = await scheduleService.submitExcuse(schedule.id, reason, myLogs, mySchedules);
      setMySchedules((prev) => prev.map((s) => (s.id === res.data.id ? res.data : s)));
      notify.success('Excuse submitted', `"${res.data.sessionTitle}" marked Excused.`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to submit excuse.');
      throw err;
    } finally {
      setActiveActionId(null);
    }
  };

  const filteredPlans = useMemo(() => {
    const q = search.trim().toLowerCase();
    return plans.filter((p) => {
      const matchesSearch =
        !q || p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q);
      const matchesGoal = goalFilter === 'all' || p.fitnessGoal === goalFilter;
      const matchesStatus = statusFilter === 'all' || p.approvalStatus === statusFilter;
      return matchesSearch && matchesGoal && matchesStatus;
    });
  }, [plans, search, goalFilter, statusFilter]);

  const openCreateModal = () => {
    setEditingPlan(null);
    reset({
      name: '',
      description: '',
      fitnessGoal: 'strength',
      durationWeeks: 8,
      startDate: getTodayIso(),
      endDate: addDaysIso(56),
      notes: '',
      approvalStatus: canApprove ? 'approved' : 'pending_review',
      exercises: [
        {
          id: `ex-${Date.now()}`,
          name: '',
          muscleGroup: '',
          sets: 3,
          reps: '10-12',
          restSeconds: 60,
          notes: '',
        },
      ],
    });
    setFormOpen(true);
  };

  const openEditModal = (plan: WorkoutPlan) => {
    setEditingPlan(plan);
    reset({
      name: plan.name,
      description: plan.description,
      fitnessGoal: plan.fitnessGoal,
      durationWeeks: plan.durationWeeks,
      startDate: plan.startDate,
      endDate: plan.endDate,
      notes: plan.notes ?? '',
      approvalStatus: plan.approvalStatus,
      exercises: plan.exercises,
    });
    setFormOpen(true);
  };

  const onSubmit = async (values: WorkoutPlanFormValues) => {
    try {
      if (editingPlan) {
        const res = await workoutPlanService.update(
          editingPlan.id,
          {
            name: values.name,
            description: values.description,
            fitnessGoal: values.fitnessGoal as FitnessGoalType,
            durationWeeks: values.durationWeeks,
            startDate: values.startDate,
            endDate: values.endDate,
            notes: values.notes,
            approvalStatus: values.approvalStatus as ApprovalStatus,
            exercises: values.exercises,
          },
          user?.name ?? 'Coach',
          'Updated exercises, schedule window, and parameters'
        );
        setPlans((prev) => prev.map((p) => (p.id === res.data.id ? res.data : p)));
        notify.success(`Updated to v${res.data.version}`, res.data.name);
      } else {
        const res = await workoutPlanService.create({
          name: values.name,
          description: values.description,
          fitnessGoal: values.fitnessGoal as FitnessGoalType,
          durationWeeks: values.durationWeeks,
          startDate: values.startDate,
          endDate: values.endDate,
          notes: values.notes,
          approvalStatus: values.approvalStatus as ApprovalStatus,
          createdBy: user?.name ?? 'Coach',
          assignedTraineeIds: [],
          exercises: values.exercises,
        });
        setPlans((prev) => [res.data, ...prev]);
        notify.success('Workout plan created', res.data.name);
      }
      setFormOpen(false);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to save workout plan.');
    }
  };

  const openAssignModal = (plan: WorkoutPlan) => {
    setAssignPlan(plan);
    setSelectedTraineeIds(plan.assignedTraineeIds);
  };

  const handleSaveAssignment = async () => {
    if (!assignPlan) return;
    setAssignSaving(true);
    try {
      const res = await workoutPlanService.assignToTrainees(assignPlan.id, selectedTraineeIds);
      setPlans((prev) => prev.map((p) => (p.id === res.data.id ? res.data : p)));
      notify.success('Plan assignments saved', `${res.data.assignedTraineeIds.length} trainee(s) assigned.`);
      setAssignPlan(null);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Assignment failed.');
    } finally {
      setAssignSaving(false);
    }
  };

  const handleApprovePlan = async (plan: WorkoutPlan) => {
    try {
      const res = await workoutPlanService.setApprovalStatus(
        plan.id,
        'approved',
        user?.name ?? 'Admin'
      );
      setPlans((prev) => prev.map((p) => (p.id === res.data.id ? res.data : p)));
      notify.success('Plan approved', `"${plan.name}" is now approved.`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Approval failed.');
    }
  };

  const columns: DataTableColumn<WorkoutPlan>[] = [
    {
      key: 'name',
      header: 'Plan Name',
      render: (row) => (
        <div>
          <p className="font-semibold text-zinc-100">{row.name}</p>
          <p className="text-xs text-zinc-400">
            v{row.version} • {row.exercises.length} exercises • By {row.createdBy}
          </p>
        </div>
      ),
    },
    {
      key: 'goal',
      header: 'Fitness Goal',
      render: (row) => (
        <StatusBadge label={FITNESS_GOAL_LABELS[row.fitnessGoal]} tone="indigo" dot={false} />
      ),
    },
    {
      key: 'duration',
      header: 'Duration',
      render: (row) => (
        <span className="text-xs text-zinc-300">
          {row.durationWeeks} wks ({formatDate(row.startDate, 'MMM d')} –{' '}
          {formatDate(row.endDate, 'MMM d')})
        </span>
      ),
    },
    {
      key: 'assigned',
      header: 'Assigned',
      render: (row) => (
        <span className="text-xs font-medium text-zinc-200">
          {row.assignedTraineeIds.length} trainee(s)
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Approval',
      render: (row) => (
        <StatusBadge
          label={APPROVAL_STATUS_LABELS[row.approvalStatus]}
          tone={getStatusTone(row.approvalStatus)}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            onClick={() => setDetailPlan(row)}
            title="View plan details"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-red-400 cursor-pointer"
          >
            <Eye className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setHistoryPlan(row)}
            title="Version history"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
          >
            <History className="h-4 w-4" />
          </button>
          {canApprove && row.approvalStatus !== 'approved' && (
            <button
              type="button"
              onClick={() => void handleApprovePlan(row)}
              title="Approve workout plan"
              className="rounded-lg p-1.5 text-emerald-400 hover:bg-emerald-500/15 hover:text-emerald-300 cursor-pointer"
            >
              <CheckCircle2 className="h-4 w-4" />
            </button>
          )}
          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => openAssignModal(row)}
                title="Assign to trainees"
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-red-400 cursor-pointer"
              >
                <UserPlus className="h-4 w-4" />
              </button>
              {canModifyPlan(row) && (
                <button
                  type="button"
                  onClick={() => openEditModal(row)}
                  title="Edit workout plan"
                  className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
                >
                  <Edit2 className="h-4 w-4" />
                </button>
              )}
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={showLogsTab ? 'Workouts & Logs' : 'Workout Plans'}
        subtitle="Create structured training templates, manage exercise blocks, track revisions, and assign plans to trainees."
        actions={
          canEdit && activeTab === 'plans' && (
            <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreateModal}>
              Create Workout Plan
            </Button>
          )
        }
      />

      {isSample && <SampleDataBanner />}

      {showLogsTab && (
        <Tabs
          items={[
            {
              id: 'plans',
              label: user?.role === 'trainee' ? 'My Workouts & Plans' : 'Workout Plans',
              icon: <Dumbbell className="h-4 w-4" />,
              badge: plans.length,
            },
            {
              id: 'logs',
              label: 'Workout Logs',
              icon: <ClipboardCheck className="h-4 w-4" />,
            },
          ]}
          activeTab={activeTab}
          onChange={setActiveTab}
        />
      )}

      {showLogsTab && activeTab === 'logs' ? (
        <WorkoutLogsPage embedded />
      ) : (
        <>

      {/* Trainee Assigned Sessions with Start/Complete Workout */}
      {userRole === 'trainee' && (
        <Card
          title="My Scheduled Workouts"
          description="Sessions assigned by your trainer. Check-in opens 10 minutes before the scheduled start time."
        >
          {mySchedules.length === 0 ? (
            <EmptyState
              title="No sessions scheduled yet"
              description="Your trainer's scheduled sessions will appear here once assigned."
              icon={<Dumbbell className="h-6 w-6" />}
            />
          ) : (
            <div className="space-y-3">
              {mySchedules.map((raw) => {
                const resolved = resolveEffectiveScheduleStatus(
                  raw,
                  myLogs,
                  nowMs,
                  mySchedules
                );
                const display = getScheduleDisplayBadge(raw, resolved.status, nowMs);
                return (
                  <div
                    key={raw.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-4"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-zinc-100">{raw.sessionTitle}</p>
                        <StatusBadge
                          label={display.label}
                          tone={display.isTimeCompletedNotEnded ? 'warning' : getStatusTone(resolved.status)}
                        />
                      </div>
                      <p className="text-xs text-zinc-400 tabular-nums">
                        {formatDate(raw.date)} • {formatTimeRange12Hour(raw.startTime, raw.endTime)} • Coach: {raw.trainerName}
                      </p>
                      <p className="text-xs text-zinc-500">
                        Plan: {raw.workoutPlanName}
                        {raw.location ? ` • ${raw.location}` : ''}
                      </p>
                      {(raw.startedAt || raw.completedAt || raw.excusedAt) && (
                        <p className="text-[11px] text-zinc-400 tabular-nums">
                          {raw.startedAt ? `Started: ${formatDateTime(raw.startedAt)}` : ''}
                          {raw.startedAt && raw.completedAt ? ' • ' : ''}
                          {raw.completedAt ? `Completed: ${formatDateTime(raw.completedAt)}` : ''}
                          {raw.excusedAt
                            ? `Excused: ${formatDateTime(raw.excusedAt)}${raw.statusTransitionReason ? ` (${raw.statusTransitionReason})` : ''}`
                            : ''}
                        </p>
                      )}
                    </div>
                    <TraineeWorkoutActionButton
                      schedule={raw}
                      logs={myLogs}
                      allSchedules={mySchedules}
                      nowMs={nowMs}
                      loading={activeActionId === raw.id}
                      onStart={handleStartWorkout}
                      onComplete={handleCompleteWorkout}
                      onExcuse={handleSubmitExcuse}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {/* Controls */}
      <div className="flex flex-col gap-3 rounded-xl border border-zinc-800 bg-zinc-900/90 p-4 shadow-2xs lg:flex-row lg:items-center lg:justify-between">
        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Search workout plans..."
          className="w-full lg:max-w-xs"
        />
        <div className="flex flex-wrap items-center gap-2.5">
          <FilterDropdown
            label="Goal"
            value={goalFilter}
            onChange={setGoalFilter}
            options={Object.entries(FITNESS_GOAL_LABELS).map(([value, label]) => ({
              value,
              label,
            }))}
          />
          <FilterDropdown
            label="Approval"
            value={statusFilter}
            onChange={setStatusFilter}
            options={Object.entries(APPROVAL_STATUS_LABELS).map(([value, label]) => ({
              value,
              label,
            }))}
          />
          <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              aria-label="Card view"
              className={`rounded-md p-1.5 cursor-pointer ${
                viewMode === 'cards' ? 'bg-red-500/20 text-red-400' : 'text-zinc-500'
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              aria-label="Table view"
              className={`rounded-md p-1.5 cursor-pointer ${
                viewMode === 'table' ? 'bg-red-500/20 text-red-400' : 'text-zinc-500'
              }`}
            >
              <List className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <LoadingSkeleton variant="cards" />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadData()} />
      ) : filteredPlans.length === 0 ? (
        <EmptyState
          title="No workout plans match your filters"
          description="Adjust your search criteria or create a new workout plan."
          icon={<Dumbbell className="h-6 w-6" />}
        />
      ) : viewMode === 'table' ? (
        <DataTable columns={columns} data={filteredPlans} keyExtractor={(r) => r.id} />
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {filteredPlans.map((plan) => (
            <Card key={plan.id}>
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge
                      label={FITNESS_GOAL_LABELS[plan.fitnessGoal]}
                      tone="indigo"
                      dot={false}
                    />
                    <StatusBadge
                      label={APPROVAL_STATUS_LABELS[plan.approvalStatus]}
                      tone={getStatusTone(plan.approvalStatus)}
                    />
                    <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[11px] font-semibold text-zinc-300">
                      v{plan.version}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-zinc-100">{plan.name}</h3>
                </div>
              </div>

              <p className="mt-2 text-xs leading-relaxed text-zinc-400">{plan.description}</p>

              <div className="mt-4 grid grid-cols-3 gap-2 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-xs">
                <div>
                  <span className="text-zinc-500">Duration</span>
                  <p className="font-semibold text-zinc-100">{plan.durationWeeks} weeks</p>
                </div>
                <div>
                  <span className="text-zinc-500">Exercises</span>
                  <p className="font-semibold text-zinc-100">{plan.exercises.length} movements</p>
                </div>
                <div>
                  <span className="text-zinc-500">Assigned</span>
                  <p className="font-semibold text-zinc-100">
                    {plan.assignedTraineeIds.length} trainee(s)
                  </p>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-3">
                <span className="text-[11px] text-zinc-500">
                  {formatDate(plan.startDate)} – {formatDate(plan.endDate)}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    leftIcon={<Eye className="h-3.5 w-3.5" />}
                    onClick={() => setDetailPlan(plan)}
                  >
                    Details
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    leftIcon={<History className="h-3.5 w-3.5" />}
                    onClick={() => setHistoryPlan(plan)}
                  >
                    History
                  </Button>
                  {canEdit && (
                    <>
                      <Button
                        size="sm"
                        variant="ghost"
                        leftIcon={<UserPlus className="h-3.5 w-3.5" />}
                        onClick={() => openAssignModal(plan)}
                      >
                        Assign
                      </Button>
                      {canModifyPlan(plan) && (
                        <Button
                          size="sm"
                          variant="outline"
                          leftIcon={<Edit2 className="h-3.5 w-3.5" />}
                          onClick={() => openEditModal(plan)}
                        >
                          Edit
                        </Button>
                      )}
                    </>
                  )}
                  {canApprove && plan.approvalStatus !== 'approved' && (
                    <Button
                      size="sm"
                      leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                      onClick={() => void handleApprovePlan(plan)}
                    >
                      Approve
                    </Button>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
        </>
      )}

      {/* Create / Edit Workout Plan Modal */}
      <Modal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingPlan ? `Edit Workout Plan (v${editingPlan.version})` : 'Create Workout Plan'}
        size="xl"
      >
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Plan name"
              placeholder="e.g. Upper/Lower Hypertrophy Phase 1"
              error={errors.name?.message}
              required
              {...register('name')}
            />
            <Select
              label="Fitness goal"
              options={Object.entries(FITNESS_GOAL_LABELS).map(([value, label]) => ({
                value,
                label,
              }))}
              error={errors.fitnessGoal?.message}
              required
              {...register('fitnessGoal')}
            />
            <Input
              label="Duration (weeks)"
              type="number"
              error={errors.durationWeeks?.message}
              required
              {...register('durationWeeks')}
            />
            <Select
              label="Approval status"
              options={Object.entries(APPROVAL_STATUS_LABELS)
                .filter(([value]) => {
                  if (canApprove) return true;
                  if (value === 'draft' || value === 'pending_review') return true;
                  return editingPlan?.approvalStatus === value;
                })
                .map(([value, label]) => ({
                  value,
                  label,
                }))}
              disabled={
                !canApprove &&
                editingPlan !== null &&
                editingPlan.approvalStatus !== 'draft' &&
                editingPlan.approvalStatus !== 'pending_review'
              }
              hint={
                !canApprove
                  ? 'Trainers submit plans as Draft or Pending Review; only administrators can approve.'
                  : undefined
              }
              error={errors.approvalStatus?.message}
              required
              {...register('approvalStatus')}
            />
            <DatePicker
              label="Start date"
              error={errors.startDate?.message}
              required
              {...register('startDate')}
            />
            <DatePicker
              label="End date"
              error={errors.endDate?.message}
              required
              {...register('endDate')}
            />
          </div>

          <Textarea
            label="Description"
            error={errors.description?.message}
            required
            {...register('description')}
          />

          <div className="space-y-3 rounded-xl border border-zinc-800 p-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-zinc-100">Exercises</h4>
              <Button
                type="button"
                size="sm"
                variant="outline"
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={() =>
                  append({
                    id: `ex-${Date.now()}-${fields.length}`,
                    name: '',
                    muscleGroup: '',
                    sets: 3,
                    reps: '10-12',
                    restSeconds: 60,
                    notes: '',
                  })
                }
              >
                Add Exercise
              </Button>
            </div>

            {errors.exercises?.message && (
              <p className="text-xs text-red-400">{errors.exercises.message}</p>
            )}

            <div className="space-y-3">
              {fields.map((field, idx) => (
                <div
                  key={field.id}
                  className="grid grid-cols-1 gap-3 rounded-lg border border-zinc-800 bg-zinc-950 p-3 sm:grid-cols-12 items-start"
                >
                  <div className="sm:col-span-4">
                    <Input
                      label="Exercise"
                      placeholder="Barbell Squat"
                      error={errors.exercises?.[idx]?.name?.message}
                      {...register(`exercises.${idx}.name`)}
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <Input
                      label="Muscle group"
                      placeholder="Legs"
                      error={errors.exercises?.[idx]?.muscleGroup?.message}
                      {...register(`exercises.${idx}.muscleGroup`)}
                    />
                  </div>
                  <div className="sm:col-span-1">
                    <Input
                      label="Sets"
                      type="number"
                      error={errors.exercises?.[idx]?.sets?.message}
                      {...register(`exercises.${idx}.sets`)}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Input
                      label="Reps"
                      placeholder="8-10"
                      error={errors.exercises?.[idx]?.reps?.message}
                      {...register(`exercises.${idx}.reps`)}
                    />
                  </div>
                  <div className="sm:col-span-1">
                    <Input
                      label="Rest (s)"
                      type="number"
                      error={errors.exercises?.[idx]?.restSeconds?.message}
                      {...register(`exercises.${idx}.restSeconds`)}
                    />
                  </div>
                  <div className="sm:col-span-1 flex sm:justify-end sm:pt-7">
                    {fields.length > 1 && (
                      <button
                        type="button"
                        onClick={() => remove(idx)}
                        aria-label="Remove exercise"
                        className="rounded-lg p-2 text-zinc-400 hover:bg-red-500/15 hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <Textarea label="Coach Notes" {...register('notes')} />

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={isSubmitting}>
              {editingPlan ? 'Save New Version' : 'Create Plan'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Plan Details Modal */}
      <Modal
        isOpen={Boolean(detailPlan)}
        onClose={() => setDetailPlan(null)}
        title={detailPlan?.name ?? 'Workout Plan Details'}
        size="lg"
      >
        {detailPlan && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge label={FITNESS_GOAL_LABELS[detailPlan.fitnessGoal]} tone="indigo" dot={false} />
              <StatusBadge
                label={APPROVAL_STATUS_LABELS[detailPlan.approvalStatus]}
                tone={getStatusTone(detailPlan.approvalStatus)}
              />
              <span className="text-xs text-zinc-400">
                Created by {detailPlan.createdBy} • Version {detailPlan.version}
              </span>
            </div>
            <p className="text-sm text-zinc-300">{detailPlan.description}</p>
            {detailPlan.notes && (
              <div className="rounded-lg border border-red-500/25 bg-red-950/25 p-3 text-xs text-red-200">
                <strong>Coaching Notes:</strong> {detailPlan.notes}
              </div>
            )}
            <div className="divide-y divide-zinc-800 rounded-xl border border-zinc-800">
              {detailPlan.exercises.map((ex, i) => (
                <div key={ex.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                  <div>
                    <p className="font-semibold text-zinc-100">
                      {i + 1}. {ex.name}
                    </p>
                    <p className="text-zinc-400">
                      {ex.muscleGroup} {ex.notes ? `• ${ex.notes}` : ''}
                    </p>
                  </div>
                  <span className="rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1 font-medium text-zinc-200 tabular-nums">
                    {ex.sets} sets × {ex.reps} • {ex.restSeconds}s rest
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>

      {/* Version History Modal */}
      <Modal
        isOpen={Boolean(historyPlan)}
        onClose={() => setHistoryPlan(null)}
        title={`Version History — ${historyPlan?.name ?? ''}`}
        size="md"
      >
        {historyPlan && (
          <ol className="space-y-4">
            {[...historyPlan.versionHistory].reverse().map((ver) => (
              <li
                key={ver.version}
                className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-red-400">Version {ver.version}</span>
                  <span className="text-zinc-500">{formatDateTime(ver.updatedAt)}</span>
                </div>
                <p className="mt-1 text-zinc-300">{ver.changeSummary}</p>
                <p className="mt-1 text-[11px] text-zinc-500">Updated by {ver.updatedBy}</p>
              </li>
            ))}
          </ol>
        )}
      </Modal>

      {/* Assign to Trainees Modal */}
      <Modal
        isOpen={Boolean(assignPlan)}
        onClose={() => setAssignPlan(null)}
        title={`Assign "${assignPlan?.name ?? ''}"`}
        description="Select trainees who should follow this workout plan."
        size="md"
      >
        <div className="space-y-4">
          {userRole === 'trainer' &&
            assignPlan &&
            assignPlan.assignedTraineeIds.some(
              (id) => !trainees.some((t) => t.id === id || t.uid === id || t.userId === id)
            ) && (
              <p className="rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-xs text-zinc-400">
                Trainees assigned under other coaches remain preserved when you save.
              </p>
            )}
          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {trainees
              .filter((t) => t.status === 'active')
              .map((t) => {
                const checked = selectedTraineeIds.includes(t.id);
                return (
                  <label
                    key={t.id}
                    className={`flex items-center justify-between rounded-lg border p-3 text-sm cursor-pointer transition-colors ${
                      checked ? 'border-red-500/40 bg-red-950/25' : 'border-zinc-800 hover:bg-zinc-800/60'
                    }`}
                  >
                    <div>
                      <p className="font-medium text-zinc-100">{t.name}</p>
                      <p className="text-xs text-zinc-400">
                        {t.email ? `${t.email} • ` : ''}
                        {FITNESS_GOAL_LABELS[t.fitnessGoal]} • Coach: {t.assignedTrainerName}
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        setSelectedTraineeIds((prev) =>
                          e.target.checked ? [...prev, t.id] : prev.filter((id) => id !== t.id)
                        );
                      }}
                      className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-red-600"
                    />
                  </label>
                );
              })}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAssignPlan(null)}>
              Cancel
            </Button>
            <Button isLoading={assignSaving} onClick={() => void handleSaveAssignment()}>
              Save Assignments
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

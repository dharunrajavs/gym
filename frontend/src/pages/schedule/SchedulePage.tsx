import { zodResolver } from '@hookform/resolvers/zod';
import {
  addDays,
  addMonths,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  startOfMonth,
  startOfWeek,
  subMonths,
} from 'date-fns';
import { CalendarDays, ChevronLeft, ChevronRight, Clock, MapPin, Plus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { Resolver } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import {
  Button,
  Card,
  DatePicker,
  EmptyState,
  ErrorState,
  Input,
  LoadingSkeleton,
  Modal,
  PageHeader,
  SampleDataBanner,
  Select,
  StatusBadge,
  Textarea,
  TraineeWorkoutActionButton,
  getStatusTone,
  notify,
} from '../../components/ui';
import { useAuth } from '../../context/useAuth';
import {
  scheduleService,
  traineeService,
  trainerService,
  workoutLogService,
  workoutPlanService,
} from '../../services/apiService';
import type {
  SessionStatus,
  Trainee,
  Trainer,
  WorkoutLog,
  WorkoutPlan,
  WorkoutSchedule,
} from '../../types';
import {
  addDaysIso,
  formatDate,
  formatDateTime,
  formatTime12Hour,
  formatTimeRange12Hour,
  getTodayIso,
  SESSION_STATUS_LABELS,
} from '../../utils/formatters';
import {
  getAllowedStatusTransitions,
  getLocalTimeZone,
  getScheduleDisplayBadge,
  getScheduleTimePhase,
  matchesTraineeProfile,
  matchesTraineeSchedule,
  normalizeTraineeEmail,
  resolveEffectiveScheduleStatus,
  validateScheduleSlot,
  validateStatusTransition,
} from '../../utils/scheduleStatus';

const scheduleFormSchema = z
  .object({
    traineeId: z.string().min(1, 'Select a trainee.'),
    trainerId: z.string().min(1, 'Select a trainer.'),
    workoutPlanId: z.string().min(1, 'Select a workout plan.'),
    sessionTitle: z.string().min(3, 'Enter a session title.'),
    date: z.string().min(1, 'Date is required.'),
    startTime: z.string().min(1, 'Start time required.'),
    endTime: z.string().min(1, 'End time required.'),
    location: z.string().optional(),
    status: z.enum(['scheduled', 'in_progress', 'completed', 'missed', 'excused']),
    notes: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.startTime && data.endTime && data.endTime <= data.startTime) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endTime'],
        message: 'End time must be strictly after start time.',
      });
    }
  });

type ScheduleFormValues = z.infer<typeof scheduleFormSchema>;

const STATUS_PILL_CLASSES: Record<SessionStatus, string> = {
  scheduled: 'bg-red-500/15 text-red-300 border-red-500/30',
  in_progress: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  completed: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  missed: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  excused: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
};

export function SchedulePage() {
  const { user } = useAuth();
  const canManage = user?.role === 'admin' || user?.role === 'trainer';

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSample, setIsSample] = useState(true);

  const [schedules, setSchedules] = useState<WorkoutSchedule[]>([]);
  const [logs, setLogs] = useState<WorkoutLog[]>([]);
  const [trainees, setTrainees] = useState<Trainee[]>([]);
  const [trainers, setTrainers] = useState<Trainer[]>([]);
  const [plans, setPlans] = useState<WorkoutPlan[]>([]);

  const todayIso = getTodayIso();
  const localTimeZone = getLocalTimeZone();
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [viewMode, setViewMode] = useState<'month' | 'week' | 'day'>('month');
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date());

  const [detailSessionId, setDetailSessionId] = useState<string | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [statusUpdating, setStatusUpdating] = useState(false);
  const [traineeActionId, setTraineeActionId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingSession, setEditingSession] = useState<WorkoutSchedule | null>(null);
  const [slotError, setSlotError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ScheduleFormValues>({
    resolver: zodResolver(scheduleFormSchema) as Resolver<ScheduleFormValues>,
  });

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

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

  const filterVisibleSchedules = useCallback(
    (items: WorkoutSchedule[], loadedTrainees: Trainee[]) => {
      if (userRole === 'trainer') {
        return items.filter((s) => s.trainerId === userId);
      }
      if (userRole === 'trainee') {
        const ids = new Set<string>();
        if (userId) ids.add(userId);
        for (const t of loadedTrainees) {
          if (matchesTraineeProfile(t, userId, userEmail)) {
            ids.add(t.id);
            if (t.uid) ids.add(t.uid);
            if (t.userId) ids.add(t.userId);
          }
        }
        return items.filter((s) => matchesTraineeSchedule(s, ids, userEmail));
      }
      return items;
    },
    [userEmail, userId, userRole]
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sRes, tRes, trRes, wpRes, lRes] = await Promise.all([
        scheduleService.list(),
        traineeService.list(),
        userRole === 'admin' || userRole === 'trainer'
          ? trainerService.list()
          : Promise.resolve({ data: [] as Trainer[], isSampleData: false, source: 'firebase' as const }),
        workoutPlanService.list(),
        workoutLogService.list(),
      ]);

      const scopedTrainees =
        userRole === 'trainer'
          ? tRes.data.filter(
              (t) => t.assignedTrainerId === userId || t.trainerId === userId
            )
          : tRes.data;
      let visible = filterVisibleSchedules(sRes.data, tRes.data);
      if (canManage) {
        visible = await scheduleService.syncExpiredSchedules(visible, lRes.data);
      }
      setSchedules(Array.from(new Map(visible.map((s) => [s.id, s])).values()));
      setLogs(lRes.data);
      setTrainees(scopedTrainees);
      setTrainers(trRes.data);
      setPlans(wpRes.data);
      setIsSample(sRes.isSampleData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load schedule.');
    } finally {
      setLoading(false);
    }
  }, [canManage, filterVisibleSchedules, userId, userRole]);

  useEffect(() => {
    let active = true;
    Promise.all([
      scheduleService.list(),
      traineeService.list(),
      userRole === 'admin' || userRole === 'trainer'
        ? trainerService.list()
        : Promise.resolve({ data: [] as Trainer[], isSampleData: false, source: 'firebase' as const }),
      workoutPlanService.list(),
      workoutLogService.list(),
    ])
      .then(async ([sRes, tRes, trRes, wpRes, lRes]) => {
        if (!active) return;
        const scopedTrainees =
          userRole === 'trainer'
            ? tRes.data.filter(
                (t) => t.assignedTrainerId === userId || t.trainerId === userId
              )
            : tRes.data;
        let visible = filterVisibleSchedules(sRes.data, tRes.data);
        if (canManage) {
          visible = await scheduleService.syncExpiredSchedules(visible, lRes.data);
        }
        if (!active) return;
        setSchedules(Array.from(new Map(visible.map((s) => [s.id, s])).values()));
        setLogs(lRes.data);
        setTrainees(scopedTrainees);
        setTrainers(trRes.data);
        setPlans(wpRes.data);
        setIsSample(sRes.isSampleData);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load schedule.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [canManage, filterVisibleSchedules, userId, userRole]);

  // Live sync so trainer's calendar & open modal immediately reflect trainee actions
  useEffect(() => {
    if (!userId) return;
    const unsubscribe = scheduleService.subscribe(
      (next) => {
        let visible = next;
        if (userRole === 'trainer') {
          visible = next.filter((s) => s.trainerId === userId);
        } else if (userRole === 'trainee') {
          visible = next.filter((s) => matchesTraineeSchedule(s, myTraineeIdSet, userEmail));
        }
        const uniqueVisible = Array.from(new Map(visible.map((s) => [s.id, s])).values());
        setSchedules(uniqueVisible);
      },
      (err) => {
        notify.error('Live schedule sync interrupted', err.message);
      }
    );
    return unsubscribe;
  }, [myTraineeIdSet, userEmail, userId, userRole]);

  const effectiveSchedules = useMemo(
    () =>
      schedules.map((s) => ({
        ...s,
        status: resolveEffectiveScheduleStatus(s, logs, nowMs, schedules).status,
      })),
    [schedules, logs, nowMs]
  );

  const detailSession = useMemo(
    () =>
      detailSessionId
        ? effectiveSchedules.find((s) => s.id === detailSessionId) ??
          schedules.find((s) => s.id === detailSessionId) ??
          null
        : null,
    [detailSessionId, effectiveSchedules, schedules]
  );

  const detailSessionRaw = useMemo(
    () =>
      detailSessionId
        ? schedules.find((s) => s.id === detailSessionId) ?? null
        : null,
    [detailSessionId, schedules]
  );

  const calendarDays = useMemo(() => {
    if (viewMode === 'month') {
      const monthStart = startOfMonth(anchorDate);
      const monthEnd = endOfMonth(anchorDate);
      const start = startOfWeek(monthStart, { weekStartsOn: 1 });
      const end = endOfWeek(monthEnd, { weekStartsOn: 1 });
      const days: Date[] = [];
      let curr = start;
      while (curr <= end) {
        days.push(curr);
        curr = addDays(curr, 1);
      }
      return days;
    }
    if (viewMode === 'week') {
      const start = startOfWeek(anchorDate, { weekStartsOn: 1 });
      return Array.from({ length: 7 }, (_, i) => addDays(start, i));
    }
    return [anchorDate];
  }, [anchorDate, viewMode]);

  const upcomingSessions = useMemo(() => {
    return [...effectiveSchedules]
      .filter((s) => s.date >= todayIso && (s.status === 'scheduled' || s.status === 'in_progress'))
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
  }, [effectiveSchedules, todayIso]);

  const assignedTraineePlans = useMemo(() => {
    if (userRole !== 'trainee') return [];
    const matchedProfile = trainees.find((t) =>
      matchesTraineeProfile(t, userId, userEmail)
    );
    return plans.filter(
      (p) =>
        p.id === matchedProfile?.currentWorkoutPlanId ||
        p.assignedTraineeIds.some((id) => myTraineeIdSet.has(id))
    );
  }, [myTraineeIdSet, plans, trainees, userEmail, userId, userRole]);

  const navigateRange = (dir: -1 | 1) => {
    if (viewMode === 'month') {
      setAnchorDate((d) => (dir === 1 ? addMonths(d, 1) : subMonths(d, 1)));
    } else if (viewMode === 'week') {
      setAnchorDate((d) => addDays(d, dir * 7));
    } else {
      setAnchorDate((d) => addDays(d, dir));
    }
  };

  const getDefaultFutureStartEnd = (targetDate: string) => {
    if (targetDate > todayIso) {
      return { date: targetDate, startTime: '08:00', endTime: '09:00' };
    }
    const now = new Date();
    if (now.getHours() >= 22) {
      return { date: addDaysIso(1), startTime: '08:00', endTime: '09:00' };
    }
    const nextHour = now.getHours() + 1;
    const endHour = nextHour + 1;
    const pad = (n: number) => String(n).padStart(2, '0');
    return {
      date: targetDate,
      startTime: `${pad(nextHour)}:00`,
      endTime: `${pad(endHour)}:00`,
    };
  };

  const openCreateModal = (presetDate?: string) => {
    setEditingSession(null);
    setSlotError(null);
    const chosenDate =
      presetDate && presetDate >= todayIso ? presetDate : todayIso;
    const { date: defaultDate, startTime, endTime } = getDefaultFutureStartEnd(chosenDate);
    reset({
      traineeId: trainees.length === 1 ? trainees[0].id : '',
      trainerId: user?.role === 'trainer' ? user.id : trainers[0]?.id ?? '',
      workoutPlanId: plans[0]?.id ?? '',
      sessionTitle: '',
      date: defaultDate,
      startTime,
      endTime,
      location: 'Studio Floor A',
      status: 'scheduled',
      notes: '',
    });
    setFormOpen(true);
  };

  const openEditModal = (s: WorkoutSchedule) => {
    setEditingSession(s);
    setSlotError(null);
    reset({
      traineeId: s.traineeId,
      trainerId: user?.role === 'trainer' ? user.id : s.trainerId,
      workoutPlanId: s.workoutPlanId,
      sessionTitle: s.sessionTitle,
      date: s.date,
      startTime: s.startTime,
      endTime: s.endTime,
      location: s.location ?? '',
      status: s.status,
      notes: s.notes ?? '',
    });
    setDetailSessionId(null);
    setFormOpen(true);
  };

  const onSubmit = async (values: ScheduleFormValues) => {
    setSlotError(null);
    const timingChanged =
      !editingSession ||
      values.date !== editingSession.date ||
      values.startTime !== editingSession.startTime ||
      values.endTime !== editingSession.endTime;

    const slotValidation = validateScheduleSlot({
      date: values.date,
      startTime: values.startTime,
      endTime: values.endTime,
      allowPastSlot: Boolean(editingSession && !timingChanged),
    });

    if (!slotValidation.valid) {
      const msg = slotValidation.error || 'Cannot schedule a workout in the past.';
      setSlotError(msg);
      notify.error(msg);
      return;
    }

    if (!editingSession && values.status !== 'scheduled') {
      const msg = 'A newly scheduled future session must start with status Scheduled.';
      setSlotError(msg);
      notify.error(msg);
      return;
    }

    if (
      user?.role === 'admin' &&
      editingSession &&
      values.status !== editingSession.status
    ) {
      const transition = validateStatusTransition(
        {
          date: values.date,
          startTime: values.startTime,
          endTime: values.endTime,
          startAtMs: slotValidation.startAtMs,
          endAtMs: slotValidation.endAtMs,
        },
        values.status
      );
      if (!transition.valid) {
        const msg = transition.error || 'This status update is not allowed at this time.';
        setSlotError(msg);
        notify.error(msg);
        return;
      }
    }

    const effectiveTrainerId =
      user?.role === 'trainer' ? user.id : values.trainerId;
    const trainee = trainees.find((t) => t.id === values.traineeId);
    const trainer = trainers.find((tr) => tr.id === effectiveTrainerId);
    const effectiveTrainerName =
      user?.role === 'trainer' ? user.name : (trainer?.name ?? 'Trainer');
    const plan = plans.find((p) => p.id === values.workoutPlanId);

    try {
      if (editingSession) {
        const updatePayload: Partial<WorkoutSchedule> =
          user?.role === 'trainer'
            ? {
                traineeId: values.traineeId,
                workoutPlanId: values.workoutPlanId,
                sessionTitle: values.sessionTitle,
                date: values.date,
                startTime: values.startTime,
                endTime: values.endTime,
                location: values.location,
                notes: values.notes,
                traineeName: trainee?.name ?? editingSession.traineeName,
                trainerName: effectiveTrainerName ?? editingSession.trainerName,
                workoutPlanName: plan?.name ?? editingSession.workoutPlanName,
              }
            : {
                ...values,
                trainerId: effectiveTrainerId,
                traineeName: trainee?.name ?? editingSession.traineeName,
                trainerName: effectiveTrainerName ?? editingSession.trainerName,
                workoutPlanName: plan?.name ?? editingSession.workoutPlanName,
                ...(values.status !== editingSession.status
                  ? { statusTransitionReason: 'Updated via Edit Session modal' }
                  : {}),
              };
        const res = await scheduleService.update(editingSession.id, updatePayload);
        setSchedules((prev) => prev.map((s) => (s.id === res.data.id ? res.data : s)));
        notify.success('Session updated');
      } else {
        const res = await scheduleService.create({
          ...values,
          status: 'scheduled',
          trainerId: effectiveTrainerId,
          traineeId: trainee?.id || trainee?.uid || values.traineeId,
          ...(trainee?.email ? { traineeEmail: trainee.email.trim().toLowerCase() } : {}),
          traineeName: trainee?.name ?? 'Trainee',
          trainerName: effectiveTrainerName,
          workoutPlanName: plan?.name ?? 'Workout Plan',
        });
        setSchedules((prev) =>
          prev.some((s) => s.id === res.data.id)
            ? prev.map((s) => (s.id === res.data.id ? res.data : s))
            : [res.data, ...prev]
        );
        notify.success(
          'Workout session scheduled',
          `Assigned to ${res.data.traineeName}${res.data.traineeEmail ? ` (${res.data.traineeEmail})` : ''} on ${formatDate(res.data.date)} (${formatTimeRange12Hour(res.data.startTime, res.data.endTime)}).`
        );
      }
      setFormOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save session.';
      setSlotError(msg);
      notify.error(msg);
    }
  };

  const handleQuickStatus = async (session: WorkoutSchedule, status: SessionStatus) => {
    if (statusUpdating) return;
    const transition = validateStatusTransition(session, status);
    if (!transition.valid) {
      notify.error(transition.error || 'This status update is not allowed at this time.');
      return;
    }
    setStatusUpdating(true);
    try {
      const reason =
        statusReason.trim() ||
        (status === 'excused'
          ? 'Marked excused by coach'
          : status === 'completed'
            ? 'Marked completed by coach'
            : status === 'missed'
              ? 'Marked missed by coach'
              : status === 'in_progress'
                ? 'Marked in progress by coach'
                : 'Reset to scheduled by coach');
      const res = await scheduleService.updateStatus(session.id, status, reason);
      setSchedules((prev) => prev.map((s) => (s.id === session.id ? res.data : s)));
      setDetailSessionId(res.data.id);
      setStatusReason('');
      notify.success(`Status updated to ${SESSION_STATUS_LABELS[status]}`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to update session status.');
    } finally {
      setStatusUpdating(false);
    }
  };

  const handleTraineeStartWorkout = async (session: WorkoutSchedule) => {
    setTraineeActionId(session.id);
    try {
      const res = await scheduleService.startWorkout(session.id, logs, schedules);
      setSchedules((prev) => prev.map((s) => (s.id === res.data.id ? res.data : s)));
      notify.success('Workout started', `"${res.data.sessionTitle}" is now In Progress.`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to start workout.');
    } finally {
      setTraineeActionId(null);
    }
  };

  const handleTraineeCompleteWorkout = async (session: WorkoutSchedule) => {
    setTraineeActionId(session.id);
    try {
      const res = await scheduleService.completeWorkout(session.id, logs, schedules);
      setSchedules((prev) => prev.map((s) => (s.id === res.data.id ? res.data : s)));
      notify.success('Workout completed', `"${res.data.sessionTitle}" marked Completed.`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to complete workout.');
    } finally {
      setTraineeActionId(null);
    }
  };

  const handleTraineeExcuse = async (session: WorkoutSchedule, reason: string) => {
    setTraineeActionId(session.id);
    try {
      const res = await scheduleService.submitExcuse(session.id, reason, logs, schedules);
      setSchedules((prev) => prev.map((s) => (s.id === res.data.id ? res.data : s)));
      notify.success('Excuse submitted', `"${res.data.sessionTitle}" marked Excused.`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to submit excuse.');
      throw err;
    } finally {
      setTraineeActionId(null);
    }
  };

  const rangeTitle =
    viewMode === 'month'
      ? format(anchorDate, 'MMMM yyyy')
      : viewMode === 'week'
        ? `Week of ${format(startOfWeek(anchorDate, { weekStartsOn: 1 }), 'MMM d, yyyy')}`
        : format(anchorDate, 'EEEE, MMM d, yyyy');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Workout Schedule"
        subtitle="Monthly, weekly, and daily training calendar with session attendance status indicators."
        actions={
          canManage && (
            <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => openCreateModal()}>
              Schedule Session
            </Button>
          )
        }
      />

      {isSample && <SampleDataBanner />}

      {/* Toolbar: View Switcher + Date Nav + Legend */}
      <div className="flex flex-col gap-3 rounded-xl border border-zinc-800 bg-zinc-900/90 p-4 shadow-2xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
            {(['month', 'week', 'day'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer ${
                  viewMode === mode
                    ? 'bg-red-600 text-white'
                    : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 ml-1">
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigateRange(-1)}
              aria-label="Previous period"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setAnchorDate(new Date())}
            >
              Today
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigateRange(1)}
              aria-label="Next period"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>

          <h2 className="ml-2 text-sm font-semibold text-zinc-100 sm:text-base">
            {rangeTitle}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <StatusBadge label="Scheduled" tone="indigo" />
          <StatusBadge label="In Progress" tone="info" />
          <StatusBadge label="Completed" tone="success" />
          <StatusBadge label="Missed" tone="error" />
          <StatusBadge label="Excused" tone="warning" />
        </div>
      </div>

      {loading ? (
        <LoadingSkeleton variant="table" rows={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadData()} />
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Calendar Grid */}
          <div className="xl:col-span-9">
            {viewMode === 'month' && (
              <div className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 shadow-2xs">
                <div className="grid grid-cols-7 border-b border-zinc-800 bg-zinc-950 text-center text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                    <div key={d} className="py-2.5">
                      {d}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7 divide-x divide-y divide-zinc-800/80">
                  {calendarDays.map((day) => {
                    const iso = format(day, 'yyyy-MM-dd');
                    const daySessions = effectiveSchedules.filter((s) => s.date === iso);
                    const inMonth = isSameMonth(day, anchorDate);
                    const isToday = iso === todayIso;
                    return (
                      <div
                        key={iso}
                        className={`min-h-[110px] p-2 transition-colors ${
                          inMonth ? 'bg-zinc-900 text-zinc-100' : 'bg-zinc-950/70 text-zinc-600'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1.5">
                          <span
                            className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${
                              isToday ? 'bg-red-600 text-white' : ''
                            }`}
                          >
                            {format(day, 'd')}
                          </span>
                          {canManage && inMonth && iso >= todayIso && (
                            <button
                              type="button"
                              onClick={() => openCreateModal(iso)}
                              title={`Schedule on ${iso}`}
                              className="rounded p-0.5 text-zinc-600 hover:bg-zinc-800 hover:text-red-400 cursor-pointer"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        <div className="space-y-1">
                          {daySessions.map((s) => {
                            const display = getScheduleDisplayBadge(s, s.status, nowMs);
                            return (
                              <button
                                key={s.id}
                                type="button"
                                title={display.label}
                                onClick={() => {
                                  setStatusReason('');
                                  setDetailSessionId(s.id);
                                }}
                                className={`w-full truncate rounded-md border px-1.5 py-1 text-left text-[11px] font-medium transition-opacity hover:opacity-85 cursor-pointer ${
                                  display.isTimeCompletedNotEnded
                                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                                    : STATUS_PILL_CLASSES[s.status]
                                }`}
                              >
                                {formatTime12Hour(s.startTime)} {(s.traineeName || 'Trainee').split(' ')[0]}
                                {display.isTimeCompletedNotEnded ? ' • Not Ended' : ''}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {viewMode === 'week' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-7">
                {calendarDays.map((day) => {
                  const iso = format(day, 'yyyy-MM-dd');
                  const daySessions = effectiveSchedules
                    .filter((s) => s.date === iso)
                    .sort((a, b) => a.startTime.localeCompare(b.startTime));
                  return (
                    <Card key={iso} bodyClassName="p-3 space-y-2">
                      <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
                        <span className="text-xs font-semibold text-zinc-200">
                          {format(day, 'EEE d')}
                        </span>
                        {canManage && iso >= todayIso && (
                          <button
                            type="button"
                            onClick={() => openCreateModal(iso)}
                            className="text-zinc-500 hover:text-red-400 cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                      {daySessions.length === 0 ? (
                        <p className="py-4 text-center text-[11px] text-zinc-500">No sessions</p>
                      ) : (
                        daySessions.map((s) => {
                          const display = getScheduleDisplayBadge(s, s.status, nowMs);
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => {
                                setStatusReason('');
                                setDetailSessionId(s.id);
                              }}
                              className={`w-full rounded-lg border p-2 text-left text-xs cursor-pointer ${
                                display.isTimeCompletedNotEnded
                                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                                  : STATUS_PILL_CLASSES[s.status]
                              }`}
                            >
                              <p className="font-semibold truncate">{s.sessionTitle}</p>
                              <p className="text-[11px] opacity-80">
                                {formatTime12Hour(s.startTime)} • {s.traineeName}
                                {display.isTimeCompletedNotEnded ? ' • Time completed, not ended' : ''}
                              </p>
                            </button>
                          );
                        })
                      )}
                    </Card>
                  );
                })}
              </div>
            )}

            {viewMode === 'day' && (
              <Card title={`Sessions on ${format(anchorDate, 'EEEE, MMM d, yyyy')}`}>
                {(() => {
                  const iso = format(anchorDate, 'yyyy-MM-dd');
                  const daySessions = effectiveSchedules
                    .filter((s) => s.date === iso)
                    .sort((a, b) => a.startTime.localeCompare(b.startTime));
                  if (daySessions.length === 0) {
                    return (
                      <EmptyState
                        title="No workouts scheduled for this day"
                        description="Select another date or create a new workout session."
                        icon={<CalendarDays className="h-6 w-6" />}
                      />
                    );
                  }
                  return (
                    <div className="space-y-3">
                      {daySessions.map((s) => (
                        <div
                          key={s.id}
                          onClick={() => {
                                setStatusReason('');
                                setDetailSessionId(s.id);
                              }}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 hover:bg-zinc-800/60 cursor-pointer"
                        >
                          <div className="space-y-1">
                            <p className="text-sm font-semibold text-zinc-100">{s.sessionTitle}</p>
                            <p className="text-xs text-zinc-400">
                              {formatTimeRange12Hour(s.startTime, s.endTime)} • Trainee: {s.traineeName} • Coach:{' '}
                              {s.trainerName}
                            </p>
                            <p className="text-xs text-zinc-500">Plan: {s.workoutPlanName}</p>
                          </div>
                          <StatusBadge
                            label={getScheduleDisplayBadge(s, s.status, nowMs).label}
                            tone={
                              getScheduleDisplayBadge(s, s.status, nowMs).isTimeCompletedNotEnded
                                ? 'warning'
                                : getStatusTone(s.status)
                            }
                          />
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </Card>
            )}
          </div>

          {/* Upcoming Workout Sessions */}
          <div className="xl:col-span-3">
            <Card title="Upcoming Sessions" description="Next scheduled workouts">
              {upcomingSessions.length === 0 ? (
                <EmptyState
                  title="Nothing upcoming"
                  description={
                    userRole === 'trainee' && assignedTraineePlans.length > 0
                      ? 'No time-slot session is scheduled yet — see your assigned workout plan(s) below.'
                      : 'Upcoming workout sessions will appear here.'
                  }
                />
              ) : (
                <div className="max-h-[460px] space-y-3 overflow-y-auto pr-1">
                  {upcomingSessions.map((s) => {
                    const rawSession = schedules.find((item) => item.id === s.id) ?? s;
                    return (
                      <div
                        key={s.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          setStatusReason('');
                          setDetailSessionId(s.id);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setStatusReason('');
                            setDetailSessionId(s.id);
                          }
                        }}
                        className="w-full rounded-xl border border-zinc-800 bg-zinc-950/50 p-3 text-left transition-colors hover:border-red-500/40 hover:bg-zinc-800/60 cursor-pointer space-y-2"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-red-400 tabular-nums">
                              {formatDate(s.date, 'MMM d')} • {formatTime12Hour(s.startTime)}
                            </span>
                            <StatusBadge
                              label={getScheduleDisplayBadge(s, s.status, nowMs).label}
                              tone={
                                getScheduleDisplayBadge(s, s.status, nowMs).isTimeCompletedNotEnded
                                  ? 'warning'
                                  : getStatusTone(s.status)
                              }
                            />
                          </div>
                          <p className="mt-1 truncate text-xs font-semibold text-zinc-100">
                            {s.sessionTitle}
                          </p>
                          <p className="mt-0.5 truncate text-[11px] text-zinc-400">
                            {s.traineeName} • {s.trainerName}
                          </p>
                        </div>
                        {user?.role === 'trainee' && (
                          <div className="flex justify-end">
                            <TraineeWorkoutActionButton
                              schedule={rawSession}
                              logs={logs}
                              allSchedules={schedules}
                              nowMs={nowMs}
                              loading={traineeActionId === rawSession.id}
                              onStart={handleTraineeStartWorkout}
                              onComplete={handleTraineeCompleteWorkout}
                              onExcuse={handleTraineeExcuse}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {userRole === 'trainee' && assignedTraineePlans.length > 0 && (
                <div className="mt-4 space-y-2 border-t border-zinc-800 pt-3">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold uppercase tracking-wider text-zinc-400">
                      Assigned Workout Plans
                    </span>
                    <Link
                      to="/trainee/workouts"
                      className="font-medium text-red-400 hover:underline"
                    >
                      Open Workouts →
                    </Link>
                  </div>
                  {assignedTraineePlans.map((plan) => (
                    <Link
                      key={plan.id}
                      to="/trainee/workouts"
                      className="block rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-xs transition-colors hover:border-red-500/40"
                    >
                      <p className="truncate font-semibold text-zinc-100">{plan.name}</p>
                      <p className="text-[11px] text-zinc-400">
                        {plan.exercises.length} exercise(s) • v{plan.version}
                      </p>
                    </Link>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      )}

      {/* Session Details Modal */}
      <Modal
        isOpen={Boolean(detailSession)}
        onClose={() => {
          setDetailSessionId(null);
          setStatusReason('');
        }}
        title={detailSession?.sessionTitle ?? 'Session Details'}
        size="md"
      >
        {detailSession && (
          <div className="space-y-4">
            {(() => {
              const display = getScheduleDisplayBadge(detailSession, detailSession.status, nowMs);
              return (
                <div className="flex items-center justify-between gap-2">
                  <StatusBadge
                    label={display.label}
                    tone={display.isTimeCompletedNotEnded ? 'warning' : getStatusTone(detailSession.status)}
                  />
                  <span className="text-xs text-zinc-400">{formatDate(detailSession.date)}</span>
                </div>
              );
            })()}

            <dl className="grid grid-cols-2 gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-4 text-xs">
              <div>
                <dt className="text-zinc-500">Assigned Trainee</dt>
                <dd className="mt-0.5 font-semibold text-zinc-100">
                  {detailSession.traineeName}
                  {detailSession.traineeEmail && (
                    <span className="block text-[11px] font-normal text-zinc-400">
                      {detailSession.traineeEmail}
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-zinc-500">Assigned Trainer</dt>
                <dd className="mt-0.5 font-semibold text-zinc-100">
                  {detailSession.trainerName}
                </dd>
              </div>
              <div>
                <dt className="text-zinc-500">Time</dt>
                <dd className="mt-0.5 inline-flex items-center gap-1 font-medium text-zinc-200 tabular-nums">
                  <Clock className="h-3.5 w-3.5 text-zinc-500" />
                  {formatTimeRange12Hour(detailSession.startTime, detailSession.endTime)}
                </dd>
              </div>
              <div>
                <dt className="text-zinc-500">Location</dt>
                <dd className="mt-0.5 inline-flex items-center gap-1 font-medium text-zinc-200">
                  <MapPin className="h-3.5 w-3.5 text-zinc-500" />
                  {detailSession.location || 'Main Floor'}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-zinc-500">Workout Plan</dt>
                <dd className="mt-0.5 font-semibold text-red-400">
                  {detailSession.workoutPlanName}
                </dd>
              </div>
            </dl>

            {detailSession.notes && (
              <p className="text-xs text-zinc-300">
                <strong>Notes:</strong> {detailSession.notes}
              </p>
            )}

            {(detailSession.statusTransitionReason ||
              detailSession.statusUpdatedAt ||
              detailSession.startedAt ||
              detailSession.completedAt ||
              detailSession.excusedAt ||
              detailSession.missedAt) && (
              <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3 text-xs text-zinc-300 space-y-1 tabular-nums">
                {detailSession.startedAt && (
                  <p>
                    <strong>Started:</strong> {formatDateTime(detailSession.startedAt)}
                  </p>
                )}
                {detailSession.completedAt && (
                  <p>
                    <strong>Completed:</strong> {formatDateTime(detailSession.completedAt)}
                  </p>
                )}
                {detailSession.excusedAt && (
                  <p>
                    <strong>Excused:</strong> {formatDateTime(detailSession.excusedAt)}
                  </p>
                )}
                {detailSession.missedAt && (
                  <p>
                    <strong>Missed recorded:</strong> {formatDateTime(detailSession.missedAt)}
                  </p>
                )}
                {detailSession.statusTransitionReason && (
                  <p>
                    <strong>Status note:</strong> {detailSession.statusTransitionReason}
                  </p>
                )}
                {detailSession.statusUpdatedAt && (
                  <p className="text-zinc-500">
                    Recorded: {formatDateTime(detailSession.statusUpdatedAt)}
                  </p>
                )}
              </div>
            )}

            {user?.role === 'trainee' && detailSessionRaw && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800 pt-3">
                <span className="text-xs text-zinc-400">
                  Check-in opens 10 minutes before {formatTime12Hour(detailSession.startTime)}.
                </span>
                <TraineeWorkoutActionButton
                  schedule={detailSessionRaw}
                  logs={logs}
                  allSchedules={schedules}
                  nowMs={nowMs}
                  loading={traineeActionId === detailSessionRaw.id}
                  onStart={handleTraineeStartWorkout}
                  onComplete={handleTraineeCompleteWorkout}
                  onExcuse={handleTraineeExcuse}
                />
              </div>
            )}

            {user?.role === 'trainer' && (() => {
              const display = getScheduleDisplayBadge(detailSession, detailSession.status, nowMs);
              return (
                <div className="space-y-3 border-t border-zinc-800 pt-3">
                  <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-xs space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-zinc-300">Attendance status (View-only)</span>
                      <StatusBadge
                        label={display.label}
                        tone={display.isTimeCompletedNotEnded ? 'warning' : getStatusTone(detailSession.status)}
                      />
                    </div>
                    <p className="text-[11px] leading-relaxed text-zinc-500">
                      {display.isTimeCompletedNotEnded
                        ? `Scheduled time completed at ${formatTime12Hour(detailSession.endTime)}, but the trainee has not ended the workout yet.`
                        : `Status updates automatically from trainee actions (Start Workout, Complete Workout, or Excuse Request) and turns Missed after the scheduled end time (${formatTime12Hour(detailSession.endTime)}).`}
                    </p>
                  </div>
                  <div className="flex justify-end">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => openEditModal(detailSession)}
                    >
                      Edit Session Details
                    </Button>
                  </div>
                </div>
              );
            })()}

            {user?.role === 'admin' && (() => {
              const transitionRules = getAllowedStatusTransitions(detailSession, nowMs);
              const phase = getScheduleTimePhase(detailSession, nowMs);
              const startLabel = formatTime12Hour(detailSession.startTime);
              const endLabel = formatTime12Hour(detailSession.endTime);
              const phaseHint =
                phase === 'before_start'
                  ? `Admin override — session hasn't started yet (${startLabel}). Only Scheduled and Excused are allowed now; In Progress & Completed unlock at ${startLabel}, and Missed unlocks after ${endLabel}.`
                  : phase === 'during'
                    ? `Admin override — session window active (${startLabel} – ${endLabel}). Missed unlocks after ${endLabel}.`
                    : phase === 'after_end'
                      ? `Admin override — session ended at ${endLabel}. Only Completed, Missed, and Excused can be recorded.`
                      : null;

              return (
                <div className="space-y-3 border-t border-zinc-800 pt-3">
                  <Input
                    label="Admin override note (optional)"
                    placeholder="e.g. Verified attendance discrepancy"
                    value={statusReason}
                    onChange={(e) => setStatusReason(e.target.value)}
                  />
                  <p className="text-xs font-medium text-zinc-400">Admin status override:</p>
                  <div className="flex flex-wrap gap-2">
                    {(['scheduled', 'in_progress', 'completed', 'missed', 'excused'] as SessionStatus[]).map(
                      (st) => {
                        const rule = transitionRules[st];
                        const isBlocked = !rule.allowed;
                        return (
                          <span
                            key={st}
                            title={isBlocked ? rule.reason : undefined}
                            className={isBlocked ? 'inline-block cursor-not-allowed' : 'inline-block'}
                          >
                            <Button
                              size="sm"
                              disabled={statusUpdating || isBlocked}
                              variant={detailSession.status === st ? 'primary' : 'outline'}
                              className={isBlocked ? 'pointer-events-none' : undefined}
                              onClick={() => void handleQuickStatus(detailSession, st)}
                            >
                              {SESSION_STATUS_LABELS[st]}
                            </Button>
                          </span>
                        );
                      }
                    )}
                  </div>
                  {phaseHint && (
                    <p className="text-[11px] leading-relaxed text-zinc-500">{phaseHint}</p>
                  )}
                  <div className="flex justify-end pt-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => openEditModal(detailSession)}
                    >
                      Edit Session Details
                    </Button>
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </Modal>

      {/* Create / Edit Schedule Modal */}
      <Modal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingSession ? 'Update Workout Session' : 'Schedule Workout Session'}
        size="lg"
      >
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          {slotError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/40 bg-rose-950/35 px-3.5 py-2.5 text-xs text-rose-200"
            >
              {slotError}
            </div>
          )}

          <Input
            label="Session title"
            placeholder="e.g. Upper Body Strength & Conditioning"
            error={errors.sessionTitle?.message}
            required
            {...register('sessionTitle')}
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {!editingSession && trainees.length === 0 && (
              <div
                role="alert"
                className="sm:col-span-2 rounded-xl border border-amber-500/30 bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-200"
              >
                No trainees are assigned to your coach account yet. Ask an Admin to assign a trainee under <strong>Trainees</strong> before scheduling a session.
              </div>
            )}
            <Select
              label="Trainee"
              placeholder={trainees.length === 0 ? 'No assigned trainees found' : 'Select a trainee...'}
              disabled={Boolean(editingSession) && user?.role === 'trainer'}
              hint={
                editingSession && user?.role === 'trainer'
                  ? 'Reassigning a trainee requires creating a new session or admin approval.'
                  : undefined
              }
              options={trainees.map((t) => ({
                value: t.id,
                label: t.email ? `${t.name} (${t.email})` : t.name,
              }))}
              error={errors.traineeId?.message}
              required
              {...register('traineeId')}
            />
            {user?.role === 'trainer' ? (
              <div className="w-full space-y-1.5">
                <label className="block text-sm font-medium text-zinc-300">
                  Trainer <span className="ml-0.5 text-red-500">*</span>
                </label>
                <input type="hidden" {...register('trainerId')} />
                <div className="flex h-10 items-center rounded-lg border border-zinc-800 bg-zinc-900 px-3 text-sm text-zinc-300">
                  {user.name}
                </div>
              </div>
            ) : (
              <Select
                label="Trainer"
                options={trainers.map((tr) => ({ value: tr.id, label: tr.name }))}
                error={errors.trainerId?.message}
                required
                {...register('trainerId')}
              />
            )}
            <Select
              label="Workout plan"
              placeholder={plans.length === 0 ? 'No workout plans found' : undefined}
              options={plans.map((p) => ({ value: p.id, label: p.name }))}
              error={errors.workoutPlanId?.message}
              required
              {...register('workoutPlanId')}
            />
            {user?.role === 'trainer' || !editingSession ? (
              <div className="w-full space-y-1.5">
                <label className="block text-sm font-medium text-zinc-300">
                  Session status
                </label>
                <input type="hidden" {...register('status')} />
                <div className="flex h-10 items-center justify-between rounded-lg border border-zinc-800 bg-zinc-900 px-3 text-sm text-zinc-300">
                  {(() => {
                    const display = editingSession
                      ? getScheduleDisplayBadge(editingSession, editingSession.status, nowMs)
                      : { label: SESSION_STATUS_LABELS.scheduled, isTimeCompletedNotEnded: false };
                    return (
                      <StatusBadge
                        label={display.label}
                        tone={
                          display.isTimeCompletedNotEnded
                            ? 'warning'
                            : getStatusTone(editingSession ? editingSession.status : 'scheduled')
                        }
                      />
                    );
                  })()}
                  <span className="text-[11px] text-zinc-500">Auto-tracked</span>
                </div>
              </div>
            ) : (
              <Select
                label="Session status"
                options={(() => {
                  const rules = getAllowedStatusTransitions(editingSession, nowMs);
                  return (Object.entries(SESSION_STATUS_LABELS) as Array<[SessionStatus, string]>)
                    .filter(([st]) => st === editingSession.status || rules[st].allowed)
                    .map(([value, label]) => ({ value, label }));
                })()}
                {...register('status')}
              />
            )}
            <DatePicker
              label={`Date (${localTimeZone})`}
              min={editingSession ? undefined : todayIso}
              error={errors.date?.message}
              required
              {...register('date')}
            />
            <Input
              label="Location"
              placeholder="Studio Floor A"
              {...register('location')}
            />
            <Input
              label="Start time"
              type="time"
              error={errors.startTime?.message}
              required
              {...register('startTime')}
            />
            <Input
              label="End time"
              type="time"
              error={errors.endTime?.message}
              required
              {...register('endTime')}
            />
          </div>

          <Textarea label="Session notes" {...register('notes')} />

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              isLoading={isSubmitting}
              disabled={!editingSession && trainees.length === 0}
            >
              {editingSession ? 'Save Session' : 'Create Session'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

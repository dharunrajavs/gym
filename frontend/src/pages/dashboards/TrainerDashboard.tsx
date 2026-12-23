import {
  Activity,
  Apple,
  ArrowRight,
  CalendarClock,
  Clock,
  Dumbbell,
  MessageSquareWarning,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Avatar,
  Button,
  DatePicker,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  Modal,
  PageHeader,
  SampleDataBanner,
  Select,
  StatusBadge,
  Textarea,
  getStatusTone,
  notify,
} from '../../components/ui';
import { useAuth } from '../../context/useAuth';
import {
  feedbackService,
  mealLogService,
  scheduleService,
  traineeService,
  workoutLogService,
} from '../../services/apiService';
import type {
  MealLog,
  ProgressFeedback,
  ReviewStatus,
  Trainee,
  WorkoutLog,
  WorkoutSchedule,
} from '../../types';
import {
  addDaysIso,
  formatDate,
  formatDateTime,
  formatTimeRange12Hour,
  getTodayIso,
  REVIEW_STATUS_LABELS,
} from '../../utils/formatters';
import {
  getScheduleDisplayBadge,
  resolveEffectiveScheduleStatus,
} from '../../utils/scheduleStatus';

const GLASS_PANEL =
  'rounded-2xl border border-white/10 bg-gradient-to-br from-zinc-900/80 via-zinc-950/80 to-black/85 backdrop-blur-md shadow-[0_0_28px_-14px_rgba(239,68,68,0.25)]';

export function TrainerDashboard() {
  const todayIso = getTodayIso();
  const sevenDaysAgoIso = addDaysIso(-6);
  const thirtyDaysAgoIso = addDaysIso(-29);
  const { user } = useAuth();
  const trainerId = user?.id;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSample, setIsSample] = useState(true);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [trainees, setTrainees] = useState<Trainee[]>([]);
  const [schedules, setSchedules] = useState<WorkoutSchedule[]>([]);
  const [logs, setLogs] = useState<WorkoutLog[]>([]);
  const [mealLogs, setMealLogs] = useState<MealLog[]>([]);
  const [feedback, setFeedback] = useState<ProgressFeedback[]>([]);

  // Follow-up review modal (replaces standalone /feedback for trainers)
  const [activeFeedback, setActiveFeedback] = useState<ProgressFeedback | null>(null);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewStatus, setReviewStatus] = useState<ReviewStatus>('resolved');
  const [nextFollowUpDate, setNextFollowUpDate] = useState(addDaysIso(7));
  const [savingReview, setSavingReview] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tRes, sRes, lRes, mRes, fbRes] = await Promise.all([
        traineeService.list(),
        scheduleService.list(),
        workoutLogService.list(),
        mealLogService.list(),
        feedbackService.list(),
      ]);

      const myTrainees = trainerId
        ? tRes.data.filter((t) => t.assignedTrainerId === trainerId)
        : tRes.data;
      const myTraineeIds = new Set(myTrainees.map((t) => t.id));
      const mySchedules = trainerId
        ? sRes.data.filter((s) => s.trainerId === trainerId)
        : sRes.data;
      const myLogs = trainerId
        ? lRes.data.filter((l) => l.trainerId === trainerId)
        : lRes.data;
      const syncedSchedules = await scheduleService.syncExpiredSchedules(mySchedules, myLogs);
      const myMealLogs = mRes.data.filter((m) => myTraineeIds.has(m.traineeId));
      const myFeedback = trainerId
        ? fbRes.data.filter((f) => f.trainerId === trainerId)
        : fbRes.data;

      setTrainees(myTrainees);
      setSchedules(syncedSchedules);
      setLogs(myLogs);
      setMealLogs(myMealLogs);
      setFeedback(myFeedback);
      setIsSample(tRes.isSampleData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load trainer dashboard.');
    } finally {
      setLoading(false);
    }
  }, [trainerId]);

  useEffect(() => {
    let active = true;
    Promise.all([
      traineeService.list(),
      scheduleService.list(),
      workoutLogService.list(),
      mealLogService.list(),
      feedbackService.list(),
    ])
      .then(async ([tRes, sRes, lRes, mRes, fbRes]) => {
        if (!active) return;
        const myTrainees = trainerId
          ? tRes.data.filter((t) => t.assignedTrainerId === trainerId)
          : tRes.data;
        const myTraineeIds = new Set(myTrainees.map((t) => t.id));
        const mySchedules = trainerId
          ? sRes.data.filter((s) => s.trainerId === trainerId)
          : sRes.data;
        const myLogs = trainerId
          ? lRes.data.filter((l) => l.trainerId === trainerId)
          : lRes.data;
        const syncedSchedules = await scheduleService.syncExpiredSchedules(mySchedules, myLogs);
        if (!active) return;
        setTrainees(myTrainees);
        setSchedules(syncedSchedules);
        setLogs(myLogs);
        setMealLogs(mRes.data.filter((m) => myTraineeIds.has(m.traineeId)));
        setFeedback(
          trainerId ? fbRes.data.filter((f) => f.trainerId === trainerId) : fbRes.data
        );
        setIsSample(tRes.isSampleData);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load trainer dashboard.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [trainerId]);

  useEffect(() => {
    if (!trainerId) return;
    return scheduleService.subscribe((next) => {
      const scoped = next.filter((s) => s.trainerId === trainerId);
      setSchedules(Array.from(new Map(scoped.map((s) => [s.id, s])).values()));
    });
  }, [trainerId]);

  const effectiveSchedules = useMemo(() => {
    return schedules.map((s) => {
      const resolved = resolveEffectiveScheduleStatus(s, logs, nowMs, schedules);
      const display = getScheduleDisplayBadge(s, resolved.status, nowMs);
      return {
        ...s,
        effectiveStatus: resolved.status,
        matchingLog: resolved.matchingLog,
        displayLabel: display.label,
        isTimeCompletedNotEnded: display.isTimeCompletedNotEnded,
      };
    });
  }, [schedules, logs, nowMs]);

  const todaysSessions = useMemo(
    () =>
      effectiveSchedules
        .filter((s) => s.date === todayIso)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [effectiveSchedules, todayIso]
  );

  const todayCounts = useMemo(() => {
    let completed = 0;
    let inProgress = 0;
    let excused = 0;
    let missed = 0;
    for (const s of todaysSessions) {
      if (s.effectiveStatus === 'completed') completed += 1;
      else if (s.effectiveStatus === 'in_progress') inProgress += 1;
      else if (s.effectiveStatus === 'excused') excused += 1;
      else if (s.effectiveStatus === 'missed') missed += 1;
    }
    return { completed, inProgress, excused, missed };
  }, [todaysSessions]);

  // Last 7 days adherence series (Emerald = Completed, Amber = Excused, Rose = Missed)
  const weeklySeries = useMemo(() => {
    const days = Array.from({ length: 7 }, (_, i) => addDaysIso(i - 6));
    const bucket = new Map<string, { label: string; completed: number; excused: number; missed: number }>();
    for (const d of days) {
      bucket.set(d, {
        label: formatDate(d, 'EEE'),
        completed: 0,
        excused: 0,
        missed: 0,
      });
    }

    const matchedIds = new Set<string>();
    for (const log of logs) {
      if (log.workoutDate < sevenDaysAgoIso || log.workoutDate > todayIso) continue;
      if (log.scheduleId) matchedIds.add(log.scheduleId);
      const entry = bucket.get(log.workoutDate);
      if (!entry) continue;
      if (log.status === 'completed') entry.completed += 1;
      else if (log.status === 'excused') entry.excused += 1;
      else if (log.status === 'missed') entry.missed += 1;
    }

    for (const s of effectiveSchedules) {
      if (s.date < sevenDaysAgoIso || s.date > todayIso) continue;
      if (matchedIds.has(s.id) || s.matchingLog) continue;
      const entry = bucket.get(s.date);
      if (!entry) continue;
      if (s.effectiveStatus === 'completed') entry.completed += 1;
      else if (s.effectiveStatus === 'excused') entry.excused += 1;
      else if (s.effectiveStatus === 'missed') entry.missed += 1;
    }

    return days.map((d) => bucket.get(d)!);
  }, [logs, effectiveSchedules, sevenDaysAgoIso, todayIso]);

  const weeklyAdherencePct = useMemo(() => {
    let completed = 0;
    let missed = 0;
    for (const d of weeklySeries) {
      completed += d.completed;
      missed += d.missed;
    }
    const denom = completed + missed;
    return denom > 0 ? Math.round((completed / denom) * 100) : null;
  }, [weeklySeries]);

  // Plan Insights: Workout Plan Adherence % vs Nutrition / Meal Log Adherence % (Last 30 Days)
  const planInsights = useMemo(() => {
    return trainees.map((t) => {
      const tLogs = logs.filter(
        (l) => l.traineeId === t.id && l.workoutDate >= thirtyDaysAgoIso && l.workoutDate <= todayIso
      );
      const tScheds = effectiveSchedules.filter(
        (s) => s.traineeId === t.id && s.date >= thirtyDaysAgoIso && s.date <= todayIso
      );
      const wCompleted =
        tLogs.filter((l) => l.status === 'completed').length +
        tScheds.filter((s) => !s.matchingLog && s.effectiveStatus === 'completed').length;
      const wMissed =
        tLogs.filter((l) => l.status === 'missed').length +
        tScheds.filter((s) => !s.matchingLog && s.effectiveStatus === 'missed').length;
      const wDenom = wCompleted + wMissed;
      const workoutPct = wDenom > 0 ? Math.round((wCompleted / wDenom) * 100) : null;

      const tMeals = mealLogs.filter(
        (m) => m.traineeId === t.id && m.mealDate >= thirtyDaysAgoIso && m.mealDate <= todayIso
      );
      const mDone = tMeals.filter((m) => m.completed).length;
      const nutritionPct = tMeals.length > 0 ? Math.round((mDone / tMeals.length) * 100) : null;

      const needsAttention =
        (workoutPct !== null && workoutPct < 70) ||
        (nutritionPct !== null && nutritionPct < 70);

      return {
        trainee: t,
        workoutPct,
        workoutSample: wDenom,
        nutritionPct,
        mealSample: tMeals.length,
        needsAttention,
      };
    });
  }, [trainees, logs, effectiveSchedules, mealLogs, thirtyDaysAgoIso, todayIso]);

  const missedFollowUps = useMemo(
    () =>
      effectiveSchedules
        .filter((s) => s.effectiveStatus === 'missed' && s.date >= sevenDaysAgoIso)
        .sort((a, b) => `${b.date} ${b.startTime}`.localeCompare(`${a.date} ${a.startTime}`)),
    [effectiveSchedules, sevenDaysAgoIso]
  );

  const pendingFeedback = useMemo(
    () =>
      feedback.filter(
        (f) =>
          f.reviewStatus === 'pending' ||
          f.reviewStatus === 'in_review' ||
          f.reviewStatus === 'follow_up_scheduled'
      ),
    [feedback]
  );

  const openFeedbackModal = (fb: ProgressFeedback) => {
    setActiveFeedback(fb);
    setReviewComment(fb.trainerComments ?? '');
    setReviewStatus(fb.reviewStatus === 'resolved' ? 'resolved' : 'in_review');
    setNextFollowUpDate(fb.followUpDate || addDaysIso(7));
  };

  const handleSaveFeedback = async () => {
    if (!activeFeedback || !user) return;
    if (reviewComment.trim().length < 3) {
      notify.error('Please enter a brief follow-up comment.');
      return;
    }
    setSavingReview(true);
    try {
      const updated = await feedbackService.addFollowUpAction(activeFeedback.id, {
        trainerComments: reviewComment.trim(),
        reviewStatus,
        followUpDate: nextFollowUpDate,
        actionTaken: `Trainer updated follow-up status to ${REVIEW_STATUS_LABELS[reviewStatus]}.`,
        performedBy: user.name,
        performedByRole: user.role,
      });
      setFeedback((prev) => prev.map((f) => (f.id === updated.data.id ? updated.data : f)));
      notify.success('Follow-up updated');
      setActiveFeedback(null);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to save follow-up.');
    } finally {
      setSavingReview(false);
    }
  };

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

  const activeTrainees = trainees.filter((t) => t.status === 'active').length;
  const totalPendingFollowUps = missedFollowUps.length + pendingFeedback.length;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Coaching Workspace — ${user?.name ?? 'Trainer'}`}
        subtitle={`Live adherence & session snapshot for ${formatDate(todayIso, 'EEEE, MMM d, yyyy')} • Updated ${formatDateTime(new Date(nowMs).toISOString())}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/schedule">
              <Button variant="outline" size="sm">
                Workout Schedule
              </Button>
            </Link>
            <Link to="/ai-insights">
              <Button size="sm">AI Insights</Button>
            </Link>
          </div>
        }
      />

      {isSample && <SampleDataBanner />}

      {/* Top KPI Row (4 clear, time-labeled cards) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Link
          to="/trainees"
          className={`${GLASS_PANEL} p-5 transition-all hover:border-emerald-500/40`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                Active Trainees
              </p>
              <p className="mt-2 text-3xl font-bold tracking-tight text-zinc-50 tabular-nums">
                {activeTrainees}
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                of {trainees.length} assigned trainee(s)
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
              <Users className="h-5 w-5" />
            </div>
          </div>
        </Link>

        <Link
          to="/schedule"
          className={`${GLASS_PANEL} p-5 transition-all hover:border-red-500/40`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                Today&apos;s Sessions
              </p>
              <p className="mt-2 text-3xl font-bold tracking-tight text-zinc-50 tabular-nums">
                {todaysSessions.length}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] tabular-nums">
                <span className="text-emerald-400">{todayCounts.completed} Done</span>
                <span className="text-sky-400">{todayCounts.inProgress} Live</span>
                <span className="text-amber-400">{todayCounts.excused} Excused</span>
                <span className="text-rose-400">{todayCounts.missed} Missed</span>
              </div>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-red-500/30 bg-red-500/10 text-red-400">
              <CalendarClock className="h-5 w-5" />
            </div>
          </div>
        </Link>

        <Link
          to="/trainer/workout-plans?tab=logs"
          className={`${GLASS_PANEL} p-5 transition-all hover:border-teal-500/40`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                Weekly Adherence
              </p>
              <p className="mt-2 text-3xl font-bold tracking-tight text-zinc-50 tabular-nums">
                {weeklyAdherencePct !== null ? `${weeklyAdherencePct}%` : '—'}
              </p>
              <p className="mt-1 text-xs text-teal-400 font-medium">
                Last 7 Days
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-teal-500/30 bg-teal-500/10 text-teal-400">
              <Activity className="h-5 w-5" />
            </div>
          </div>
        </Link>

        <div className={`${GLASS_PANEL} p-5`}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                Pending Follow-Ups
              </p>
              <p className="mt-2 text-3xl font-bold tracking-tight text-zinc-50 tabular-nums">
                {totalPendingFollowUps}
              </p>
              <p className="mt-1 text-xs text-amber-400 tabular-nums">
                {missedFollowUps.length} missed (7d) • {pendingFeedback.length} feedback
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
              <MessageSquareWarning className="h-5 w-5" />
            </div>
          </div>
        </div>
      </div>

      {/* Today's Workout Sessions (Read-Only Dynamic Statuses) + Pending Follow-Ups Queue */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className={`${GLASS_PANEL} lg:col-span-7 p-5`}>
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3.5 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                Today&apos;s Workout Sessions
              </h3>
              <p className="text-xs text-zinc-400">
                Read-only dynamic status driven by trainee Start / Complete / Excuse actions
              </p>
            </div>
            <Link to="/schedule" className="text-xs font-medium text-red-400 hover:text-red-300">
              Full calendar →
            </Link>
          </div>

          {todaysSessions.length === 0 ? (
            <EmptyState
              title="No sessions scheduled today"
              description="Schedule a future session from the Workout Schedule page."
              icon={<Clock className="h-6 w-6" />}
            />
          ) : (
            <div className="space-y-3">
              {todaysSessions.map((session) => (
                <div
                  key={session.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/5 bg-white/[0.03] p-3.5 hover:bg-white/[0.06] transition-colors"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-400 tabular-nums">
                        <Clock className="h-3.5 w-3.5" />
                        {formatTimeRange12Hour(session.startTime, session.endTime)}
                      </span>
                      <StatusBadge
                        label={session.displayLabel}
                        tone={
                          session.isTimeCompletedNotEnded
                            ? 'warning'
                            : getStatusTone(session.effectiveStatus)
                        }
                      />
                    </div>
                    <p className="truncate text-sm font-semibold text-zinc-100">
                      {session.sessionTitle}
                    </p>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-400 tabular-nums">
                      <span>{session.traineeName}</span>
                      {session.startedAt && (
                        <span>Started {formatDateTime(session.startedAt)}</span>
                      )}
                      {session.completedAt && (
                        <span className="text-emerald-400">
                          Ended {formatDateTime(session.completedAt)}
                        </span>
                      )}
                      {session.excusedAt && (
                        <span className="text-amber-400">
                          Excused {formatDateTime(session.excusedAt)}
                        </span>
                      )}
                    </div>
                  </div>

                  <Link
                    to={`/trainees/${session.traineeId}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-red-500/40 hover:text-red-300"
                  >
                    View Trainee <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Actionable Pending Follow-Ups Queue */}
        <section className={`${GLASS_PANEL} lg:col-span-5 p-5 space-y-4`}>
          <div className="border-b border-white/10 pb-3">
            <h3 className="text-sm font-semibold text-zinc-100">Pending Follow-Ups</h3>
            <p className="text-xs text-zinc-400">
              Unread trainee feedback &amp; recent missed sessions (Last 7 Days)
            </p>
          </div>

          {totalPendingFollowUps === 0 ? (
            <EmptyState
              title="All caught up"
              description="No missed sessions or pending trainee feedback right now."
            />
          ) : (
            <div className="space-y-3 max-h-[340px] overflow-y-auto pr-1">
              {pendingFeedback.map((fb) => (
                <div
                  key={fb.id}
                  className="rounded-xl border border-amber-500/20 bg-amber-950/15 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Avatar name={fb.traineeName} size="xs" />
                      <span className="truncate text-xs font-semibold text-zinc-100">
                        {fb.traineeName}
                      </span>
                    </div>
                    <StatusBadge
                      label={REVIEW_STATUS_LABELS[fb.reviewStatus]}
                      tone={getStatusTone(fb.reviewStatus)}
                    />
                  </div>
                  <p className="line-clamp-2 text-xs text-zinc-300">{fb.traineeFeedback}</p>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                    <span>Due {formatDate(fb.followUpDate)}</span>
                    <div className="flex items-center gap-2">
                      <Link
                        to={`/trainees/${fb.traineeId}`}
                        className="text-zinc-300 hover:text-red-400 hover:underline"
                      >
                        Profile
                      </Link>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openFeedbackModal(fb)}
                      >
                        Respond
                      </Button>
                    </div>
                  </div>
                </div>
              ))}

              {missedFollowUps.slice(0, 4).map((s) => (
                <div
                  key={`miss-${s.id}`}
                  className="rounded-xl border border-rose-500/25 bg-rose-950/15 p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="truncate text-xs font-semibold text-zinc-100">
                      {s.traineeName} • {s.sessionTitle}
                    </p>
                    <p className="text-[11px] text-rose-300 tabular-nums">
                      Missed {formatDate(s.date)} • {formatTimeRange12Hour(s.startTime, s.endTime)}
                    </p>
                  </div>
                  <Link
                    to={`/trainees/${s.traineeId}`}
                    className="shrink-0 text-xs font-medium text-red-400 hover:underline"
                  >
                    Follow up →
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Analytics & Plan Insights Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Weekly Adherence Chart (Teal/Green = Completed, Amber = Excused, Rose = Missed) */}
        <section className={`${GLASS_PANEL} lg:col-span-6 p-5`}>
          <div className="mb-4 border-b border-white/10 pb-3">
            <h3 className="text-sm font-semibold text-zinc-100">
              Weekly Adherence Chart (Last 7 Days)
            </h3>
            <p className="text-xs text-zinc-400">
              Green = Completed • Amber = Excused • Rose = Missed
            </p>
          </div>
          {weeklySeries.every((d) => d.completed === 0 && d.excused === 0 && d.missed === 0) ? (
            <EmptyState
              title="No sessions in the last 7 days"
              description="Chart populates automatically as trainees log or complete workouts."
            />
          ) : (
            <div className="h-68 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weeklySeries} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                  <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#a1a1aa' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#a1a1aa' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#09090b',
                      borderRadius: '0.75rem',
                      borderColor: 'rgba(255,255,255,0.12)',
                      color: '#fafafa',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', color: '#a1a1aa' }} />
                  <Bar dataKey="completed" name="Completed" fill="#10b981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="excused" name="Excused" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="missed" name="Missed" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        {/* Plan Insights: Workout Plan Adherence % vs Nutrition / Meal Log Adherence % */}
        <section className={`${GLASS_PANEL} lg:col-span-6 p-5`}>
          <div className="mb-4 flex items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                Plan Insights (Last 30 Days)
              </h3>
              <p className="text-xs text-zinc-400">
                Workout adherence vs. Nutrition / Meal log adherence per trainee
              </p>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-zinc-400">
              <Link to="/trainer/workout-plans?tab=logs" className="hover:text-emerald-400">
                Workout Logs
              </Link>
              <span>•</span>
              <Link to="/trainer/nutrition-plans?tab=logs" className="hover:text-amber-400">
                Meal Logs
              </Link>
            </div>
          </div>

          {planInsights.length === 0 ? (
            <EmptyState
              title="No assigned trainees yet"
              description="Plan insights appear once trainees are assigned to you."
            />
          ) : (
            <div className="space-y-3 max-h-68 overflow-y-auto pr-1">
              {planInsights.map((row) => (
                <div
                  key={row.trainee.id}
                  className="rounded-xl border border-white/5 bg-white/[0.03] p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Link
                      to={`/trainees/${row.trainee.id}`}
                      className="flex items-center gap-2.5 min-w-0 hover:text-red-400 transition-colors"
                    >
                      <Avatar name={row.trainee.name} size="xs" />
                      <span className="truncate text-xs font-semibold text-zinc-100">
                        {row.trainee.name}
                      </span>
                    </Link>
                    <StatusBadge
                      label={
                        row.needsAttention
                          ? 'Needs Coaching'
                          : row.workoutPct === null && row.nutritionPct === null
                            ? 'No Logs Yet'
                            : 'On Track'
                      }
                      tone={
                        row.needsAttention
                          ? 'error'
                          : row.workoutPct === null && row.nutritionPct === null
                            ? 'neutral'
                            : 'success'
                      }
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-[11px]">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-zinc-400">
                        <span className="inline-flex items-center gap-1">
                          <Dumbbell className="h-3 w-3 text-emerald-400" /> Workout
                        </span>
                        <span className="font-semibold text-zinc-200 tabular-nums">
                          {row.workoutPct !== null ? `${row.workoutPct}%` : '—'}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                        <div
                          className="h-full rounded-full bg-emerald-500 transition-all"
                          style={{ width: `${row.workoutPct ?? 0}%` }}
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-zinc-400">
                        <span className="inline-flex items-center gap-1">
                          <Apple className="h-3 w-3 text-teal-400" /> Nutrition
                        </span>
                        <span className="font-semibold text-zinc-200 tabular-nums">
                          {row.nutritionPct !== null ? `${row.nutritionPct}%` : '—'}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                        <div
                          className="h-full rounded-full bg-teal-400 transition-all"
                          style={{ width: `${row.nutritionPct ?? 0}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Follow-Up Response Modal */}
      <Modal
        isOpen={Boolean(activeFeedback)}
        onClose={() => setActiveFeedback(null)}
        title={`Respond to ${activeFeedback?.traineeName ?? 'Trainee'}`}
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setActiveFeedback(null)}>
              Cancel
            </Button>
            <Button isLoading={savingReview} onClick={() => void handleSaveFeedback()}>
              Save Follow-Up
            </Button>
          </>
        }
      >
        {activeFeedback && (
          <div className="space-y-4">
            <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-xs text-zinc-300">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-1">
                Trainee Message
              </p>
              {activeFeedback.traineeFeedback}
            </div>
            <Textarea
              label="Trainer comment"
              required
              rows={3}
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              placeholder="Write your coaching follow-up note..."
            />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Select
                label="Review status"
                value={reviewStatus}
                onChange={(e) => setReviewStatus(e.target.value as ReviewStatus)}
                options={[
                  { value: 'in_review', label: 'In Review' },
                  { value: 'follow_up_scheduled', label: 'Follow-Up Scheduled' },
                  { value: 'resolved', label: 'Resolved' },
                ]}
              />
              <DatePicker
                label="Next follow-up date"
                value={nextFollowUpDate}
                onChange={(e) => setNextFollowUpDate(e.target.value)}
              />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

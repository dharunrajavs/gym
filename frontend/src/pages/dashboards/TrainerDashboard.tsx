import {
  CalendarCheck,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  MessageSquareWarning,
  Users,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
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
  Card,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  SampleDataBanner,
  StatCard,
  StatusBadge,
  getStatusTone,
} from '../../components/ui';
import { useAuth } from '../../context/useAuth';
import {
  analyticsService,
  feedbackService,
  scheduleService,
  traineeService,
  workoutLogService,
} from '../../services/apiService';
import type {
  ActivityFeedItem,
  ProgressFeedback,
  Trainee,
  WorkoutLog,
  WorkoutSchedule,
} from '../../types';
import {
  FITNESS_GOAL_LABELS,
  formatDate,
  formatDateTime,
  formatTimeRange12Hour,
  getTodayIso,
  REVIEW_STATUS_LABELS,
  SESSION_STATUS_LABELS,
} from '../../utils/formatters';
import { resolveEffectiveScheduleStatus } from '../../utils/scheduleStatus';

export function TrainerDashboard() {
  const todayIso = getTodayIso();
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSample, setIsSample] = useState(true);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const [trainees, setTrainees] = useState<Trainee[]>([]);
  const [schedules, setSchedules] = useState<WorkoutSchedule[]>([]);
  const [logs, setLogs] = useState<WorkoutLog[]>([]);
  const [feedback, setFeedback] = useState<ProgressFeedback[]>([]);
  const [activityFeed, setActivityFeed] = useState<ActivityFeedItem[]>([]);
  const [weeklyCompletion, setWeeklyCompletion] = useState<
    Array<{ week: string; completed: number; missed: number; excused: number }>
  >([]);

  const trainerId = user?.id;

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tRes, sRes, lRes, fbRes, ovRes] = await Promise.all([
        traineeService.list(),
        scheduleService.list(),
        workoutLogService.list(),
        feedbackService.list(),
        analyticsService.getDashboardOverview(),
      ]);

      const myTrainees = trainerId
        ? tRes.data.filter((t) => t.assignedTrainerId === trainerId)
        : tRes.data;
      const mySchedules = trainerId
        ? sRes.data.filter((s) => s.trainerId === trainerId)
        : sRes.data;
      const myLogs = trainerId
        ? lRes.data.filter((l) => l.trainerId === trainerId)
        : lRes.data;
      const syncedSchedules = await scheduleService.syncExpiredSchedules(mySchedules, myLogs);
      const myFeedback = trainerId
        ? fbRes.data.filter((f) => f.trainerId === trainerId)
        : fbRes.data;

      setTrainees(myTrainees);
      setSchedules(syncedSchedules);
      setLogs(myLogs);
      setFeedback(myFeedback);
      setActivityFeed(ovRes.data.activityFeed);
      setWeeklyCompletion(ovRes.data.weeklyCompletion);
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
      feedbackService.list(),
      analyticsService.getDashboardOverview(),
    ])
      .then(async ([tRes, sRes, lRes, fbRes, ovRes]) => {
        if (!active) return;
        const mySchedules = trainerId ? sRes.data.filter((s) => s.trainerId === trainerId) : sRes.data;
        const myLogs = trainerId ? lRes.data.filter((l) => l.trainerId === trainerId) : lRes.data;
        const syncedSchedules = await scheduleService.syncExpiredSchedules(mySchedules, myLogs);
        if (!active) return;
        setTrainees(
          trainerId ? tRes.data.filter((t) => t.assignedTrainerId === trainerId) : tRes.data
        );
        setSchedules(syncedSchedules);
        setLogs(myLogs);
        setFeedback(trainerId ? fbRes.data.filter((f) => f.trainerId === trainerId) : fbRes.data);
        setActivityFeed(ovRes.data.activityFeed);
        setWeeklyCompletion(ovRes.data.weeklyCompletion);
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
      setSchedules(next.filter((s) => s.trainerId === trainerId));
    });
  }, [trainerId]);

  if (loading) {
    return (
      <div className="space-y-6">
        <LoadingSkeleton variant="cards" />
        <LoadingSkeleton variant="table" rows={5} />
      </div>
    );
  }

  if (error) {
    return <ErrorState message={error} onRetry={() => void loadData()} />;
  }

  const effectiveSchedules = schedules.map((s) => ({
    ...s,
    status: resolveEffectiveScheduleStatus(s, logs, nowMs, schedules).status,
  }));
  const activeTrainees = trainees.filter((t) => t.status === 'active').length;
  const todaysSessions = effectiveSchedules.filter((s) => s.date === todayIso);
  const completedWorkouts = logs.filter((l) => l.status === 'completed').length;
  const unmatchedMissedSchedules = effectiveSchedules.filter(
    (s) =>
      s.status === 'missed' &&
      !resolveEffectiveScheduleStatus(s, logs, nowMs, schedules).matchingLog
  ).length;
  const missedWorkouts = logs.filter((l) => l.status === 'missed').length + unmatchedMissedSchedules;
  const pendingFollowUps = feedback.filter(
    (f) => f.reviewStatus === 'pending' || f.reviewStatus === 'follow_up_scheduled' || f.reviewStatus === 'in_review'
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Coaching Workspace — ${user?.name ?? 'Trainer'}`}
        subtitle="Monitor assigned trainees, today's sessions, workout adherence, and upcoming follow-up reviews."
        actions={
          <div className="flex items-center gap-2">
            <Link to="/schedule">
              <Button variant="outline" size="sm">
                Open Schedule
              </Button>
            </Link>
            <Link to="/feedback">
              <Button size="sm">Review Follow-Ups</Button>
            </Link>
          </div>
        }
      />

      {isSample && <SampleDataBanner />}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard
          title="Assigned Trainees"
          value={trainees.length}
          subtitle="Under your coaching"
          icon={<Users className="h-5 w-5" />}
          tone="indigo"
        />
        <StatCard
          title="Active Trainees"
          value={activeTrainees}
          subtitle="On active plans"
          icon={<CalendarCheck className="h-5 w-5" />}
          tone="success"
        />
        <StatCard
          title="Today's Sessions"
          value={todaysSessions.length}
          subtitle={formatDate(todayIso)}
          icon={<Clock className="h-5 w-5" />}
          tone="indigo"
        />
        <StatCard
          title="Completed Workouts"
          value={completedWorkouts}
          subtitle="Logged by roster"
          icon={<CheckCircle2 className="h-5 w-5" />}
          tone="success"
        />
        <StatCard
          title="Missed Workouts"
          value={missedWorkouts}
          subtitle="Needs check-in"
          icon={<XCircle className="h-5 w-5" />}
          tone="error"
        />
        <StatCard
          title="Pending Follow-Ups"
          value={pendingFollowUps.length}
          subtitle="Awaiting action"
          icon={<MessageSquareWarning className="h-5 w-5" />}
          tone="warning"
        />
      </div>

      {/* Main Split: Today's Sessions + Workout Completion Chart */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card
          className="lg:col-span-6"
          title="Today's Workout Sessions"
          description={`Scheduled coaching sessions for ${formatDate(todayIso)}`}
          action={
            <Link to="/schedule" className="text-xs font-medium text-red-400 hover:text-red-300">
              Full calendar →
            </Link>
          }
        >
          {todaysSessions.length === 0 ? (
            <EmptyState
              title="No sessions scheduled today"
              description="Schedule a new session from the Workout Schedule page."
            />
          ) : (
            <div className="space-y-3">
              {todaysSessions.map((session) => (
                <div
                  key={session.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-red-400 tabular-nums">
                        {formatTimeRange12Hour(session.startTime, session.endTime)}
                      </span>
                      <StatusBadge
                        label={SESSION_STATUS_LABELS[session.status]}
                        tone={getStatusTone(session.status)}
                      />
                    </div>
                    <p className="truncate text-sm font-semibold text-zinc-100">
                      {session.sessionTitle}
                    </p>
                    <p className="text-xs text-zinc-400">
                      Trainee:{' '}
                      <Link
                        to={`/trainees/${session.traineeId}`}
                        className="font-medium text-zinc-200 hover:text-red-400 underline-offset-2 hover:underline"
                      >
                        {session.traineeName}
                      </Link>
                      {session.location ? ` • ${session.location}` : ''}
                    </p>
                  </div>

                  <div className="text-right text-[11px] text-zinc-400 tabular-nums space-y-0.5">
                    {session.startedAt && (
                      <p>Started {formatDateTime(session.startedAt)}</p>
                    )}
                    {session.completedAt && (
                      <p className="text-emerald-400">
                        Done {formatDateTime(session.completedAt)}
                      </p>
                    )}
                    {session.excusedAt && (
                      <p className="text-amber-400">
                        Excused {formatDateTime(session.excusedAt)}
                      </p>
                    )}
                    {!session.startedAt && !session.completedAt && !session.excusedAt && (
                      <p className="text-zinc-500">Live status</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card
          className="lg:col-span-6"
          title={isSample ? 'Workout Completion Chart (Sample)' : 'Workout Completion Chart'}
          description="Weekly adherence distribution across your roster"
        >
          {weeklyCompletion.length === 0 ? (
            <EmptyState
              title="No weekly stats yet"
              description="Weekly adherence charts appear once workout logs accumulate."
            />
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={weeklyCompletion}
                  margin={{ top: 10, right: 12, left: -16, bottom: 0 }}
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

      {/* Upcoming Reviews & Recent Trainee Activities */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card
          className="lg:col-span-6"
          title="Upcoming Reviews & Follow-Ups"
          description="Trainee check-ins requiring trainer comments or verification"
          action={
            <Link to="/feedback" className="text-xs font-medium text-red-400 hover:text-red-300">
              Manage all →
            </Link>
          }
        >
          {pendingFollowUps.length === 0 ? (
            <EmptyState
              title="All caught up"
              description="No pending trainee follow-ups at the moment."
              icon={<ClipboardCheck className="h-6 w-6" />}
            />
          ) : (
            <div className="space-y-3">
              {pendingFollowUps.map((fb) => (
                <div
                  key={fb.id}
                  className="rounded-xl border border-zinc-800 bg-zinc-950/50 p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <Avatar name={fb.traineeName} size="xs" />
                      <span className="text-sm font-semibold text-zinc-100">
                        {fb.traineeName}
                      </span>
                    </div>
                    <StatusBadge
                      label={REVIEW_STATUS_LABELS[fb.reviewStatus]}
                      tone={getStatusTone(fb.reviewStatus)}
                    />
                  </div>
                  <p className="text-xs text-zinc-300 line-clamp-2">{fb.traineeFeedback}</p>
                  <div className="flex items-center justify-between text-[11px] text-zinc-500">
                    <span>Follow-up due: {formatDate(fb.followUpDate)}</span>
                    <Link
                      to={`/trainees/${fb.traineeId}`}
                      className="font-medium text-red-400 hover:underline"
                    >
                      View profile
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card
          className="lg:col-span-6"
          title="Assigned Roster & Recent Activity"
          description="Quick access to trainee profiles and latest check-ins"
        >
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {trainees.slice(0, 4).map((t) => (
                <Link
                  key={t.id}
                  to={`/trainees/${t.id}`}
                  className="flex items-center gap-2.5 rounded-lg border border-zinc-800 bg-zinc-950/50 p-2.5 hover:border-red-500/40 hover:bg-red-950/20 transition-colors"
                >
                  <Avatar name={t.name} size="sm" />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-zinc-100">{t.name}</p>
                    <p className="truncate text-[11px] text-zinc-400">
                      {FITNESS_GOAL_LABELS[t.fitnessGoal]} • {t.currentWeightKg} kg
                    </p>
                  </div>
                </Link>
              ))}
            </div>

            <div className="border-t border-zinc-800 pt-3">
              <p className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Recent Activities
              </p>
              <ul className="space-y-2.5">
                {activityFeed.slice(0, 4).map((act) => (
                  <li key={act.id} className="flex items-start justify-between gap-2 text-xs">
                    <span className="text-zinc-300">
                      <strong className="font-medium text-zinc-100">{act.actorName}</strong>{' '}
                      {act.action} {act.target}
                    </span>
                    <span className="shrink-0 text-[11px] text-zinc-500">
                      {formatDateTime(act.timestamp)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

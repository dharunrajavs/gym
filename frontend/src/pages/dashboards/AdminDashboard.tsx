import {
  CalendarClock,
  Clock,
  MessageSquareWarning,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  SampleDataBanner,
  StatusBadge,
  getStatusTone,
} from '../../components/ui';
import {
  auditLogService,
  feedbackService,
  scheduleService,
  traineeService,
  trainerService,
} from '../../services/apiService';
import type {
  AuditLog,
  ProgressFeedback,
  Trainee,
  Trainer,
  WorkoutSchedule,
} from '../../types';
import {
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
  'rounded-2xl border border-white/10 bg-gradient-to-br from-zinc-900/80 via-zinc-950/80 to-black/85 backdrop-blur-md shadow-[0_0_28px_-14px_rgba(239,68,68,0.28)]';

export function AdminDashboard() {
  const todayIso = getTodayIso();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSample, setIsSample] = useState(true);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [trainees, setTrainees] = useState<Trainee[]>([]);
  const [trainers, setTrainers] = useState<Trainer[]>([]);
  const [schedules, setSchedules] = useState<WorkoutSchedule[]>([]);
  const [feedback, setFeedback] = useState<ProgressFeedback[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tRes, trRes, sRes, fbRes, audRes] = await Promise.all([
        traineeService.list(),
        trainerService.list(),
        scheduleService.list(),
        feedbackService.list(),
        auditLogService.list(8),
      ]);
      setTrainees(tRes.data);
      setTrainers(trRes.data);
      setSchedules(sRes.data);
      setFeedback(fbRes.data);
      setAuditLogs(audRes.data);
      setIsSample(tRes.isSampleData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      traineeService.list(),
      trainerService.list(),
      scheduleService.list(),
      feedbackService.list(),
      auditLogService.list(8),
    ])
      .then(([tRes, trRes, sRes, fbRes, audRes]) => {
        if (!active) return;
        setTrainees(tRes.data);
        setTrainers(trRes.data);
        setSchedules(sRes.data);
        setFeedback(fbRes.data);
        setAuditLogs(audRes.data);
        setIsSample(tRes.isSampleData);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load admin overview.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return scheduleService.subscribe((next) => {
      const unique = Array.from(new Map(next.map((s) => [s.id, s])).values());
      setSchedules(unique);
    });
  }, []);

  const todaysSessions = useMemo(() => {
    return schedules
      .filter((s) => s.date === todayIso)
      .map((s) => {
        const resolved = resolveEffectiveScheduleStatus(s, [], nowMs, schedules);
        const display = getScheduleDisplayBadge(s, resolved.status, nowMs);
        return {
          ...s,
          effectiveStatus: resolved.status,
          displayLabel: display.label,
          isTimeCompletedNotEnded: display.isTimeCompletedNotEnded,
        };
      })
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
  }, [schedules, todayIso, nowMs]);

  const statusCounts = useMemo(() => {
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

  const unresolvedFeedback = useMemo(
    () =>
      feedback.filter(
        (f) =>
          f.reviewStatus === 'pending' ||
          f.reviewStatus === 'in_review' ||
          f.reviewStatus === 'follow_up_scheduled'
      ),
    [feedback]
  );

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
  const activeTrainers = trainers.filter((t) => t.status === 'active').length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Studio Oversight"
        subtitle={`Minimal operational view for ${formatDate(todayIso, 'EEEE, MMM d, yyyy')} — updated ${formatDateTime(new Date(nowMs).toISOString())}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/trainers">
              <Button variant="outline" size="sm">
                Manage Trainers
              </Button>
            </Link>
            <Link to="/trainees">
              <Button size="sm" leftIcon={<UserPlus className="h-4 w-4" />}>
                Trainees
              </Button>
            </Link>
          </div>
        }
      />

      {isSample && <SampleDataBanner />}

      {/* Top KPI Row (4 compact glass cards) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Link
          to="/trainees"
          className={`${GLASS_PANEL} p-5 transition-all hover:border-red-500/40 hover:shadow-[0_0_28px_-10px_rgba(239,68,68,0.45)]`}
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
                {trainees.length} total registered
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
              <Users className="h-5 w-5" />
            </div>
          </div>
        </Link>

        <Link
          to="/trainers"
          className={`${GLASS_PANEL} p-5 transition-all hover:border-red-500/40 hover:shadow-[0_0_28px_-10px_rgba(239,68,68,0.45)]`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                Active Trainers
              </p>
              <p className="mt-2 text-3xl font-bold tracking-tight text-zinc-50 tabular-nums">
                {activeTrainers}
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                {trainers.length} total coaches
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-500/30 bg-sky-500/10 text-sky-400">
              <UserCheck className="h-5 w-5" />
            </div>
          </div>
        </Link>

        <Link
          to="/schedule"
          className={`${GLASS_PANEL} p-5 transition-all hover:border-red-500/40 hover:shadow-[0_0_28px_-10px_rgba(239,68,68,0.45)]`}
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
                <span className="text-emerald-400">{statusCounts.completed} Done</span>
                <span className="text-sky-400">{statusCounts.inProgress} Live</span>
                <span className="text-amber-400">{statusCounts.excused} Excused</span>
                <span className="text-rose-400">{statusCounts.missed} Missed</span>
              </div>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-red-500/30 bg-red-500/10 text-red-400">
              <CalendarClock className="h-5 w-5" />
            </div>
          </div>
        </Link>

        <Link
          to="/feedback"
          className={`${GLASS_PANEL} p-5 transition-all hover:border-red-500/40 hover:shadow-[0_0_28px_-10px_rgba(239,68,68,0.45)]`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                Open Feedback
              </p>
              <p className="mt-2 text-3xl font-bold tracking-tight text-zinc-50 tabular-nums">
                {unresolvedFeedback.length}
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                {feedback.length} total feedback records
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
              <MessageSquareWarning className="h-5 w-5" />
            </div>
          </div>
        </Link>
      </div>

      {/* Main Content: Today's Schedule Snapshot + Quick Action Queue */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Today's Schedule Snapshot (Read-Only) */}
        <section className={`${GLASS_PANEL} lg:col-span-7 p-5 flex flex-col`}>
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3.5 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                Today&apos;s Schedule Snapshot
              </h3>
              <p className="text-xs text-zinc-400">
                Read-only operational view • live trainee check-in statuses
              </p>
            </div>
            <Link
              to="/schedule"
              className="text-xs font-medium text-red-400 hover:text-red-300 whitespace-nowrap"
            >
              Open calendar →
            </Link>
          </div>

          {todaysSessions.length === 0 ? (
            <EmptyState
              title="No sessions scheduled today"
              description="Sessions scheduled for today will appear here in real time."
              icon={<Clock className="h-6 w-6" />}
            />
          ) : (
            <div className="space-y-2.5">
              {todaysSessions.map((session) => (
                <div
                  key={session.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/5 bg-white/[0.03] px-3.5 py-3 transition-colors hover:bg-white/[0.06]"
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
                    <p className="truncate text-sm font-medium text-zinc-100">
                      {session.sessionTitle}
                    </p>
                    <p className="truncate text-xs text-zinc-400">
                      Trainee:{' '}
                      <Link
                        to={`/trainees/${session.traineeId}`}
                        className="text-zinc-200 hover:text-red-400 hover:underline underline-offset-2"
                      >
                        {session.traineeName}
                      </Link>
                      {' • '}Trainer: <span className="text-zinc-300">{session.trainerName}</span>
                    </p>
                  </div>

                  <div className="text-right text-[11px] text-zinc-400 tabular-nums space-y-0.5">
                    {session.startedAt && (
                      <p>Started {formatDateTime(session.startedAt)}</p>
                    )}
                    {session.completedAt && (
                      <p className="text-emerald-400">
                        Ended {formatDateTime(session.completedAt)}
                      </p>
                    )}
                    {session.excusedAt && (
                      <p className="text-amber-400">
                        Excused {formatDateTime(session.excusedAt)}
                      </p>
                    )}
                    {!session.startedAt && !session.completedAt && !session.excusedAt && (
                      <p className="text-zinc-500">Read-only</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Quick Action Queue: Unresolved Feedback + Recent Audit Events */}
        <section className="lg:col-span-5 space-y-6">
          <div className={`${GLASS_PANEL} p-5`}>
            <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3 mb-3.5">
              <div className="flex items-center gap-2">
                <MessageSquareWarning className="h-4 w-4 text-amber-400" />
                <h3 className="text-sm font-semibold text-zinc-100">
                  Unresolved Feedback
                </h3>
              </div>
              <Link
                to="/feedback"
                className="text-xs font-medium text-red-400 hover:text-red-300"
              >
                View all →
              </Link>
            </div>

            {unresolvedFeedback.length === 0 ? (
              <p className="py-4 text-center text-xs text-zinc-400">
                All feedback items are resolved.
              </p>
            ) : (
              <div className="space-y-2.5">
                {unresolvedFeedback.slice(0, 4).map((item) => (
                  <Link
                    key={item.id}
                    to="/feedback"
                    className="block rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2.5 transition-colors hover:border-amber-500/30 hover:bg-white/[0.06]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-zinc-100">
                        {item.traineeName}
                      </span>
                      <StatusBadge
                        label={REVIEW_STATUS_LABELS[item.reviewStatus]}
                        tone={getStatusTone(item.reviewStatus)}
                      />
                    </div>
                    <p className="mt-1 line-clamp-1 text-xs text-zinc-400">
                      {item.traineeFeedback}
                    </p>
                    <p className="mt-1 text-[11px] text-zinc-500 tabular-nums">
                      Coach: {item.trainerName} • Follow-up {formatDate(item.followUpDate)}
                    </p>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <div className={`${GLASS_PANEL} p-5`}>
            <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3 mb-3.5">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-red-400" />
                <h3 className="text-sm font-semibold text-zinc-100">
                  Recent Audit &amp; Access Events
                </h3>
              </div>
              <Link
                to="/audit-logs"
                className="text-xs font-medium text-red-400 hover:text-red-300"
              >
                Full log →
              </Link>
            </div>

            {auditLogs.length === 0 ? (
              <p className="py-4 text-center text-xs text-zinc-400">
                No audit events recorded yet.
              </p>
            ) : (
              <div className="space-y-2.5">
                {auditLogs.slice(0, 5).map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2.5 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <StatusBadge label={entry.action} tone="indigo" dot={false} />
                      <span className="text-[10px] text-zinc-500 whitespace-nowrap tabular-nums">
                        {formatDateTime(entry.createdAt)}
                      </span>
                    </div>
                    <p className="line-clamp-2 text-zinc-300">{entry.summary}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

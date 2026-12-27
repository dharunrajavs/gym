import {
  AlertTriangle,
  Brain,
  Check,
  Clock,
  Copy,
  Flame,
  ShieldCheck,
  Sparkles,
  Timer,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { roleAiService } from '../../services/aiService';
import type {
  AiAssistantRole,
  RoleAiAssistantResponse,
  WorkoutLog,
  WorkoutPlan,
  WorkoutSchedule,
} from '../../types';
import { formatDateTime } from '../../utils/formatters';
import { getSessionCountdown } from '../../utils/scheduleStatus';
import { Button, Card, StatusBadge, notify } from '../ui';

export interface RoleAiAssistantPanelProps {
  role: AiAssistantRole;
  actorUid: string;
  actorName: string;
  title?: string;
  description?: string;
  traineeId?: string;
  traineeName?: string;
  workoutSchedules?: WorkoutSchedule[];
  workoutLogs?: WorkoutLog[];
  workoutPlan?: WorkoutPlan | null;
  totalTrainees?: number;
  activeTrainees?: number;
  totalTrainers?: number;
  pendingReviewFlags?: number;
  auditLogCount?: number;
  onUseDraft?: (text: string, kind: string) => void;
  compact?: boolean;
}

const ROLE_LABELS: Record<AiAssistantRole, string> = {
  admin: 'Admin Gym Intelligence',
  trainer: 'Trainer Log Assistant',
  trainee: 'Trainee Session Coach',
};

const ROLE_BADGE_TONES: Record<AiAssistantRole, 'indigo' | 'warning' | 'success'> = {
  admin: 'indigo',
  trainer: 'warning',
  trainee: 'success',
};

export function RoleAiAssistantPanel({
  role,
  actorUid,
  actorName,
  title,
  description,
  traineeId,
  traineeName,
  workoutSchedules = [],
  workoutLogs = [],
  workoutPlan = null,
  totalTrainees,
  activeTrainees,
  totalTrainers,
  pendingReviewFlags,
  auditLogCount,
  onUseDraft,
  compact = false,
}: RoleAiAssistantPanelProps) {
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<RoleAiAssistantResponse | null>(null);
  const [assistantError, setAssistantError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (role !== 'trainee') return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [role]);

  const traineeTargetSchedule = useMemo(() => {
    if (role !== 'trainee' || workoutSchedules.length === 0) return null;
    const rank = { in_progress: 0, scheduled: 1, completed: 2, excused: 3, missed: 4 };
    return [...workoutSchedules].sort((a, b) => {
      const diff = rank[a.status] - rank[b.status];
      return diff !== 0 ? diff : `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`);
    })[0];
  }, [role, workoutSchedules]);

  // Always compute countdown in local browser timezone with live ticks.
  const liveCountdown = useMemo(() => {
    if (!traineeTargetSchedule) return null;
    return getSessionCountdown(traineeTargetSchedule, workoutLogs, nowMs, workoutSchedules);
  }, [traineeTargetSchedule, workoutLogs, workoutSchedules, nowMs]);

  const handleRun = async () => {
    setLoading(true);
    setAssistantError(null);
    try {
      const res = await roleAiService.runRoleAssistant({
        role,
        actorUid,
        actorName,
        traineeId,
        traineeName,
        workoutSchedules,
        workoutLogs,
        workoutPlan,
        totalTrainees,
        activeTrainees,
        totalTrainers,
        pendingReviewFlags,
        auditLogCount,
        referenceNowIso: new Date().toISOString(),
      });
      setResponse(res);
      notify.success('AI brief ready', `${ROLE_LABELS[role]} updated and logged.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI assistant request failed.';
      setAssistantError(msg);
      notify.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async (id: string, body: string) => {
    try {
      await navigator.clipboard.writeText(body);
      setCopiedId(id);
      notify.success('Copied to clipboard');
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      notify.error('Could not copy text in this browser.');
    }
  };

  return (
    <Card
      title={title ?? ROLE_LABELS[role]}
      description={
        description ??
        (role === 'admin'
          ? 'Studio-wide KPI summary, open review flags, and audit-safe recommendations.'
          : role === 'trainer'
            ? 'Summarizes assigned logs, flags repeated missed sessions or stalled lifts, and drafts 12-hour AM/PM follow-ups.'
            : 'Live countdown, check-in window status, warm-up/form/rest cues, excuse note drafting, and streak summary.')
      }
      action={
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge label={ROLE_LABELS[role]} tone={ROLE_BADGE_TONES[role]} dot={false} />
          <Button
            size="sm"
            isLoading={loading}
            leftIcon={<Sparkles className="h-3.5 w-3.5" />}
            onClick={() => void handleRun()}
          >
            {response ? 'Refresh Brief' : 'Generate AI Brief'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Live Local Countdown Bar for Trainees */}
        {role === 'trainee' && liveCountdown && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-950/20 px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Timer className="h-4 w-4 shrink-0 text-red-400" />
              <div className="min-w-0">
                <p className="font-semibold text-zinc-100 truncate">
                  {liveCountdown.sessionTitle} • {liveCountdown.timeRange12h}
                </p>
                <p className="text-zinc-300">{liveCountdown.summary}</p>
              </div>
            </div>
            <StatusBadge
              label={liveCountdown.statusLabel}
              tone={
                liveCountdown.statusLabel.includes('Not Ended')
                  ? 'warning'
                  : liveCountdown.phase === 'check_in_open' || liveCountdown.phase === 'in_progress'
                    ? 'success'
                    : liveCountdown.phase === 'ended_missed'
                      ? 'error'
                      : liveCountdown.phase === 'excused'
                        ? 'warning'
                        : 'indigo'
              }
            />
          </div>
        )}

        {assistantError && (
          <div
            role="alert"
            className="rounded-xl border border-amber-500/30 bg-amber-950/25 px-3.5 py-2.5 text-xs text-amber-200"
          >
            {assistantError}
          </div>
        )}

        {!response ? (
          <div className="flex items-start gap-3 rounded-xl border border-dashed border-zinc-800 bg-zinc-950/50 p-4 text-xs text-zinc-400">
            <Brain className="h-5 w-5 shrink-0 text-red-400 mt-0.5" />
            <div className="space-y-1">
              <p className="font-medium text-zinc-200">
                On-demand {role}-scoped assistant ready
              </p>
              <p>
                Click <strong>Generate AI Brief</strong> to run the grounded analytics assistant
                against your authorized {role === 'trainee' ? 'personal' : role === 'trainer' ? 'assigned' : 'studio-wide'} records.
                Every run is recorded in <code className="text-zinc-300">auditLogs</code>.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-zinc-100">{response.headline}</p>
                <span className="text-[11px] text-zinc-500">
                  {formatDateTime(response.generatedAt)} • {response.source}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-zinc-300">{response.summary}</p>
              {response.highlights.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {response.highlights.map((h) => (
                    <span
                      key={h}
                      className="rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-0.5 text-[11px] font-medium text-zinc-300"
                    >
                      {h}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {response.readOnlyStatusNotice && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-[11px] text-amber-200">
                <ShieldCheck className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                <span>{response.readOnlyStatusNotice}</span>
              </div>
            )}

            {response.streak && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-2.5 text-center">
                  <p className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
                    <Flame className="h-3.5 w-3.5 text-red-400" /> Streak
                  </p>
                  <p className="mt-0.5 text-base font-bold text-zinc-100 tabular-nums">
                    {response.streak.currentStreak}
                  </p>
                </div>
                <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-2.5 text-center">
                  <p className="text-[11px] text-zinc-400">Completed</p>
                  <p className="mt-0.5 text-base font-bold text-emerald-400 tabular-nums">
                    {response.streak.completedLast30Days}
                  </p>
                </div>
                <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-2.5 text-center">
                  <p className="text-[11px] text-zinc-400">Missed</p>
                  <p className="mt-0.5 text-base font-bold text-rose-400 tabular-nums">
                    {response.streak.missedLast30Days}
                  </p>
                </div>
                <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-2.5 text-center">
                  <p className="text-[11px] text-zinc-400">Excused</p>
                  <p className="mt-0.5 text-base font-bold text-amber-400 tabular-nums">
                    {response.streak.excusedLast30Days}
                  </p>
                </div>
              </div>
            )}

            {response.alerts.length > 0 && (
              <div className="space-y-2">
                {response.alerts.map((alert) => (
                  <div
                    key={`${alert.category}-${alert.title}`}
                    className="flex items-start gap-2.5 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-xs"
                  >
                    <AlertTriangle
                      className={`h-4 w-4 shrink-0 mt-0.5 ${
                        alert.severity === 'HIGH'
                          ? 'text-rose-400'
                          : alert.severity === 'MEDIUM'
                            ? 'text-amber-400'
                            : 'text-sky-400'
                      }`}
                    />
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-semibold text-zinc-100">{alert.title}</p>
                      <p className="text-zinc-400">{alert.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {response.cues && !compact && (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-xs space-y-1.5">
                  <p className="font-semibold text-zinc-100">Warm-Up</p>
                  <ul className="space-y-1 text-zinc-400">
                    {response.cues.warmUp.map((item) => (
                      <li key={item}>• {item}</li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-xs space-y-1.5">
                  <p className="font-semibold text-zinc-100">Form Cues</p>
                  <ul className="space-y-1 text-zinc-400">
                    {response.cues.formCues.map((item) => (
                      <li key={item}>• {item}</li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-xs space-y-1">
                  <p className="font-semibold text-zinc-100 inline-flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-red-400" /> Rest Pacing
                  </p>
                  <p className="text-zinc-400">{response.cues.restPacing}</p>
                </div>
                <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-xs space-y-1.5">
                  <p className="font-semibold text-zinc-100">Cool-Down</p>
                  <ul className="space-y-1 text-zinc-400">
                    {response.cues.coolDown.map((item) => (
                      <li key={item}>• {item}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {response.drafts.length > 0 && (
              <div className="space-y-2">
                {response.drafts.map((draft) => (
                  <div
                    key={draft.id}
                    className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-xs space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-100">{draft.title}</span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          leftIcon={
                            copiedId === draft.id ? (
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )
                          }
                          onClick={() => void handleCopy(draft.id, draft.body)}
                        >
                          {copiedId === draft.id ? 'Copied' : 'Copy'}
                        </Button>
                        {onUseDraft && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => onUseDraft(draft.body, draft.kind)}
                          >
                            Use Draft
                          </Button>
                        )}
                      </div>
                    </div>
                    <p className="text-zinc-300 leading-relaxed">{draft.body}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

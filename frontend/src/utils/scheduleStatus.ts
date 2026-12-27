import { format } from 'date-fns';
import type {
  RoleAiAssistantCountdown,
  SessionStatus,
  WorkoutLog,
  WorkoutSchedule,
} from '../types';
import {
  formatCountdownDuration,
  formatTime12Hour,
  formatTimeRange12Hour,
} from './formatters';

export function getLocalTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';
  } catch {
    return 'Local';
  }
}

/**
 * Explicit shorthand alias mapping for mock/demo lookup only.
 * Live Firebase Auth requires RFC-valid email syntax and rejects addresses
 * without a TLD (e.g. `dharunrajavs@2006`). Never merges distinct real accounts.
 */
const DEMO_EMAIL_ALIASES: Record<string, string> = {
  'dharunrajavs@2006': 'dharunrajavs2006@gmail.com',
};

export function normalizeTraineeEmail(email?: string): string {
  const lowered = email?.trim().toLowerCase() ?? '';
  if (!lowered) return '';
  return DEMO_EMAIL_ALIASES[lowered] ?? lowered;
}

export function matchesTraineeProfile(
  trainee: { id: string; uid?: string; userId?: string; email?: string },
  userId?: string,
  userEmail?: string
): boolean {
  if (
    userId &&
    (trainee.id === userId || trainee.uid === userId || trainee.userId === userId)
  ) {
    return true;
  }
  const normalizedUserEmail = normalizeTraineeEmail(userEmail);
  return Boolean(
    normalizedUserEmail && normalizeTraineeEmail(trainee.email) === normalizedUserEmail
  );
}

export function matchesTraineeSchedule(
  schedule: Pick<WorkoutSchedule, 'traineeId' | 'traineeEmail'>,
  traineeIdSet: ReadonlySet<string>,
  traineeEmail?: string
): boolean {
  if (traineeIdSet.has(schedule.traineeId)) return true;
  const normalized = normalizeTraineeEmail(traineeEmail);
  return Boolean(
    normalized && normalizeTraineeEmail(schedule.traineeEmail) === normalized
  );
}

export function parseLocalDateTimeMs(dateStr: string, timeStr: string): number {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(timeStr.trim());
  if (!dateMatch || !timeMatch) return NaN;

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) {
    return NaN;
  }

  const parsed = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return NaN;
  }
  return parsed.getTime();
}

export interface ScheduleSlotValidationResult {
  valid: boolean;
  error?: string;
  startAtMs: number;
  endAtMs: number;
  timeZone: string;
  timezoneOffsetMinutes: number;
}

export function validateScheduleSlot(params: {
  date: string;
  startTime: string;
  endTime: string;
  now?: Date;
  allowPastSlot?: boolean;
}): ScheduleSlotValidationResult {
  const now = params.now ?? new Date();
  const timeZone = getLocalTimeZone();
  const timezoneOffsetMinutes = now.getTimezoneOffset();
  const startAtMs = parseLocalDateTimeMs(params.date, params.startTime);
  const endAtMs = parseLocalDateTimeMs(params.date, params.endTime);

  if (!Number.isFinite(startAtMs) || !Number.isFinite(endAtMs)) {
    return {
      valid: false,
      error: 'Enter a valid session date (YYYY-MM-DD) and start/end time (HH:mm).',
      startAtMs: 0,
      endAtMs: 0,
      timeZone,
      timezoneOffsetMinutes,
    };
  }

  if (endAtMs <= startAtMs) {
    return {
      valid: false,
      error: 'End time must be strictly after start time.',
      startAtMs,
      endAtMs,
      timeZone,
      timezoneOffsetMinutes,
    };
  }

  if (!params.allowPastSlot) {
    const todayLocal = format(now, 'yyyy-MM-dd');
    if (params.date < todayLocal) {
      return {
        valid: false,
        error: `Cannot schedule a workout on a past date (${params.date}). Select today (${todayLocal}) or a future date.`,
        startAtMs,
        endAtMs,
        timeZone,
        timezoneOffsetMinutes,
      };
    }

    if (startAtMs < now.getTime()) {
      return {
        valid: false,
        error: `Cannot schedule a workout in the past (${formatTimeRange12Hour(params.startTime, params.endTime)} on ${params.date} has already passed for local time ${formatTime12Hour(now)} ${timeZone}).`,
        startAtMs,
        endAtMs,
        timeZone,
        timezoneOffsetMinutes,
      };
    }
  }

  return {
    valid: true,
    startAtMs,
    endAtMs,
    timeZone,
    timezoneOffsetMinutes,
  };
}

export function findMatchingWorkoutLog(
  schedule: WorkoutSchedule,
  logs: WorkoutLog[],
  allSchedules?: WorkoutSchedule[]
): WorkoutLog | undefined {
  const exactMatch = logs.find((l) => l.scheduleId && l.scheduleId === schedule.id);
  if (exactMatch) return exactMatch;

  // Fallback for legacy logs without scheduleId: only match when the
  // (traineeId, date, workoutPlanId) combination uniquely identifies one session,
  // so one unlinked log cannot overwrite multiple sessions on the same day.
  if (allSchedules) {
    const siblingCount = allSchedules.filter(
      (s) =>
        s.traineeId === schedule.traineeId &&
        s.date === schedule.date &&
        s.workoutPlanId === schedule.workoutPlanId
    ).length;
    if (siblingCount > 1) return undefined;
  }

  return logs.find(
    (l) =>
      !l.scheduleId &&
      l.traineeId === schedule.traineeId &&
      l.workoutDate === schedule.date &&
      l.workoutPlanId === schedule.workoutPlanId
  );
}

export function getScheduleTimestampBounds(schedule: WorkoutSchedule): {
  startAtMs: number;
  endAtMs: number;
} {
  const parsedStart = parseLocalDateTimeMs(schedule.date, schedule.startTime);
  const parsedEnd = parseLocalDateTimeMs(schedule.date, schedule.endTime);

  return {
    startAtMs: Number.isFinite(parsedStart)
      ? parsedStart
      : (schedule.startAtMs ?? 0),
    endAtMs: Number.isFinite(parsedEnd)
      ? parsedEnd
      : (schedule.endAtMs ?? 0),
  };
}

function parseIsoMs(value?: string): number {
  if (!value) return 0;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : 0;
}

export interface EffectiveScheduleResolution {
  status: SessionStatus;
  needsAutoMissPersistence: boolean;
  matchingLog?: WorkoutLog;
  startAtMs: number;
  endAtMs: number;
}

export function resolveEffectiveScheduleStatus(
  schedule: WorkoutSchedule,
  logs: WorkoutLog[] = [],
  nowMs = Date.now(),
  allSchedules?: WorkoutSchedule[]
): EffectiveScheduleResolution {
  const matchingLog = findMatchingWorkoutLog(schedule, logs, allSchedules);
  const { startAtMs, endAtMs } = getScheduleTimestampBounds(schedule);

  const isAutoTransition = Boolean(
    schedule.statusTransitionReason?.startsWith('Automated transition:')
  );
  const isCreationDefault =
    schedule.status === 'scheduled' && !schedule.statusTransitionReason;
  const hasExplicitManualStatus =
    !isAutoTransition &&
    !isCreationDefault &&
    Boolean(schedule.statusTransitionReason || schedule.statusUpdatedBy);
  const manualOverrideAtMs = hasExplicitManualStatus
    ? parseIsoMs(schedule.statusUpdatedAt ?? schedule.updatedAt)
    : 0;
  const logUpdatedAtMs = matchingLog
    ? parseIsoMs(matchingLog.updatedAt ?? matchingLog.createdAt)
    : 0;

  // Apply trainee workout log when it is newer than any manual coach status override.
  const logTakesPrecedence =
    Boolean(matchingLog) &&
    matchingLog!.status !== 'unreported' &&
    (!hasExplicitManualStatus || logUpdatedAtMs > manualOverrideAtMs);

  if (logTakesPrecedence && matchingLog) {
    if (matchingLog.status === 'completed') {
      return {
        status: 'completed',
        needsAutoMissPersistence: false,
        matchingLog,
        startAtMs,
        endAtMs,
      };
    }
    if (matchingLog.status === 'excused') {
      return {
        status: 'excused',
        needsAutoMissPersistence: false,
        matchingLog,
        startAtMs,
        endAtMs,
      };
    }
    if (matchingLog.status === 'missed') {
      return {
        status: 'missed',
        needsAutoMissPersistence: false,
        matchingLog,
        startAtMs,
        endAtMs,
      };
    }
  }

  // Respect explicit terminal statuses saved on the schedule.
  if (schedule.status === 'completed') {
    return {
      status: 'completed',
      needsAutoMissPersistence: false,
      matchingLog,
      startAtMs,
      endAtMs,
    };
  }

  if (schedule.status === 'excused') {
    return {
      status: 'excused',
      needsAutoMissPersistence: false,
      matchingLog,
      startAtMs,
      endAtMs,
    };
  }

  if (schedule.status === 'missed') {
    return {
      status: 'missed',
      needsAutoMissPersistence: false,
      matchingLog,
      startAtMs,
      endAtMs,
    };
  }

  // If coach explicitly set Scheduled or In Progress after the session ended, honor it.
  if (hasExplicitManualStatus && endAtMs > 0 && manualOverrideAtMs >= endAtMs) {
    return {
      status: schedule.status,
      needsAutoMissPersistence: false,
      matchingLog,
      startAtMs,
      endAtMs,
    };
  }

  // Time-aware transitions for active/upcoming sessions without a terminal override.
  // In Progress is strictly entered when the trainee starts the workout (not from clock alone).
  if (schedule.status === 'in_progress') {
    return {
      status: 'in_progress',
      needsAutoMissPersistence: false,
      matchingLog,
      startAtMs,
      endAtMs,
    };
  }

  if (endAtMs > 0 && nowMs > endAtMs) {
    return {
      status: 'missed',
      needsAutoMissPersistence: schedule.status === 'scheduled',
      matchingLog,
      startAtMs,
      endAtMs,
    };
  }

  return {
    status: 'scheduled',
    needsAutoMissPersistence: false,
    matchingLog,
    startAtMs,
    endAtMs,
  };
}

export type ScheduleTimePhase = 'before_start' | 'during' | 'after_end' | 'unknown';

export interface StatusTransitionRule {
  allowed: boolean;
  reason?: string;
}

export function getScheduleTimePhase(
  schedule: Pick<WorkoutSchedule, 'date' | 'startTime' | 'endTime' | 'startAtMs' | 'endAtMs'>,
  nowMs = Date.now()
): ScheduleTimePhase {
  const { startAtMs, endAtMs } = getScheduleTimestampBounds(schedule as WorkoutSchedule);
  if (startAtMs <= 0 || endAtMs <= 0 || endAtMs <= startAtMs) {
    return 'unknown';
  }
  if (nowMs < startAtMs) return 'before_start';
  if (nowMs <= endAtMs) return 'during';
  return 'after_end';
}

export function getAllowedStatusTransitions(
  schedule: Pick<WorkoutSchedule, 'date' | 'startTime' | 'endTime' | 'startAtMs' | 'endAtMs'>,
  nowMs = Date.now()
): Record<SessionStatus, StatusTransitionRule> {
  const phase = getScheduleTimePhase(schedule, nowMs);
  const startLabel = formatTime12Hour(schedule.startTime);
  const endLabel = formatTime12Hour(schedule.endTime);

  if (phase === 'before_start') {
    return {
      scheduled: { allowed: true },
      excused: { allowed: true },
      in_progress: {
        allowed: false,
        reason: `Available after session starts (${startLabel}).`,
      },
      completed: {
        allowed: false,
        reason: `Available after session starts (${startLabel}).`,
      },
      missed: {
        allowed: false,
        reason: `Available after session ends (${endLabel}).`,
      },
    };
  }

  if (phase === 'during') {
    return {
      scheduled: {
        allowed: false,
        reason: `Session already started at ${startLabel}.`,
      },
      in_progress: { allowed: true },
      completed: { allowed: true },
      excused: { allowed: true },
      missed: {
        allowed: false,
        reason: `Available after session ends (${endLabel}).`,
      },
    };
  }

  if (phase === 'after_end') {
    return {
      scheduled: {
        allowed: false,
        reason: `Session window ended at ${endLabel}.`,
      },
      in_progress: {
        allowed: false,
        reason: `Session window ended at ${endLabel}.`,
      },
      completed: { allowed: true },
      missed: { allowed: true },
      excused: { allowed: true },
    };
  }

  return {
    scheduled: { allowed: true },
    in_progress: { allowed: true },
    completed: { allowed: true },
    missed: { allowed: true },
    excused: { allowed: true },
  };
}

export function validateStatusTransition(
  schedule: Pick<WorkoutSchedule, 'date' | 'startTime' | 'endTime' | 'startAtMs' | 'endAtMs'>,
  nextStatus: SessionStatus,
  nowMs = Date.now()
): { valid: boolean; error?: string; phase: ScheduleTimePhase } {
  const phase = getScheduleTimePhase(schedule, nowMs);
  const rules = getAllowedStatusTransitions(schedule, nowMs);
  const rule = rules[nextStatus];
  if (!rule.allowed) {
    const startLabel = formatTime12Hour(schedule.startTime);
    const endLabel = formatTime12Hour(schedule.endTime);
    const statusLabel =
      nextStatus === 'in_progress'
        ? 'In Progress'
        : nextStatus.charAt(0).toUpperCase() + nextStatus.slice(1);
    return {
      valid: false,
      phase,
      error: `Cannot mark session as ${statusLabel} (${startLabel} – ${endLabel}). ${rule.reason ?? ''}`.trim(),
    };
  }
  return { valid: true, phase };
}

export const EARLY_CHECKIN_GRACE_MINUTES = 10;

export interface TraineeWorkoutActionState {
  action: 'start' | 'complete' | 'none';
  enabled: boolean;
  label: string;
  reason?: string;
  effectiveStatus: SessionStatus;
  windowStartMs: number;
  endAtMs: number;
}

export function getTraineeWorkoutActionState(
  schedule: WorkoutSchedule,
  logs: WorkoutLog[] = [],
  nowMs = Date.now(),
  allSchedules?: WorkoutSchedule[],
  earlyGraceMinutes = EARLY_CHECKIN_GRACE_MINUTES
): TraineeWorkoutActionState {
  const resolution = resolveEffectiveScheduleStatus(schedule, logs, nowMs, allSchedules);
  const { status: effectiveStatus, startAtMs, endAtMs } = resolution;
  const graceMs = Math.max(0, earlyGraceMinutes) * 60_000;
  const windowStartMs = startAtMs > 0 ? startAtMs - graceMs : 0;
  const startLabel = formatTime12Hour(schedule.startTime);
  const endLabel = formatTime12Hour(schedule.endTime);

  if (effectiveStatus === 'completed') {
    return {
      action: 'none',
      enabled: false,
      label: 'Completed',
      reason: 'Workout already completed.',
      effectiveStatus,
      windowStartMs,
      endAtMs,
    };
  }

  if (effectiveStatus === 'excused') {
    return {
      action: 'none',
      enabled: false,
      label: 'Excused',
      reason: 'Session is excused. Contact your trainer for overrides.',
      effectiveStatus,
      windowStartMs,
      endAtMs,
    };
  }

  if (effectiveStatus === 'missed') {
    return {
      action: 'none',
      enabled: false,
      label: 'Missed',
      reason: `Session ended at ${endLabel} and is marked Missed. Contact your trainer for overrides.`,
      effectiveStatus,
      windowStartMs,
      endAtMs,
    };
  }

  // Only show Complete Workout after the trainee/trainer has actually started the session.
  if (schedule.status === 'in_progress') {
    return {
      action: 'complete',
      enabled: true,
      label: 'Complete Workout',
      effectiveStatus: 'in_progress',
      windowStartMs,
      endAtMs,
    };
  }

  if (windowStartMs > 0 && nowMs < windowStartMs) {
    const windowLabel = formatTime12Hour(new Date(windowStartMs));
    const reason =
      earlyGraceMinutes > 0
        ? `Starts at ${startLabel} (check-in opens at ${windowLabel})`
        : `Starts at ${startLabel}`;
    return {
      action: 'start',
      enabled: false,
      label: 'Start Workout',
      reason,
      effectiveStatus,
      windowStartMs,
      endAtMs,
    };
  }

  if (endAtMs > 0 && nowMs > endAtMs) {
    return {
      action: 'none',
      enabled: false,
      label: 'Missed',
      reason: `Session window ended at ${endLabel}.`,
      effectiveStatus: 'missed',
      windowStartMs,
      endAtMs,
    };
  }

  return {
    action: 'start',
    enabled: true,
    label: 'Start Workout',
    effectiveStatus,
    windowStartMs,
    endAtMs,
  };
}

export function validateTraineeWorkoutStart(
  schedule: WorkoutSchedule,
  logs: WorkoutLog[] = [],
  nowMs = Date.now(),
  allSchedules?: WorkoutSchedule[],
  earlyGraceMinutes = EARLY_CHECKIN_GRACE_MINUTES
): { valid: boolean; error?: string } {
  if (schedule.status === 'in_progress') {
    return { valid: false, error: 'This workout is already in progress.' };
  }
  const state = getTraineeWorkoutActionState(
    schedule,
    logs,
    nowMs,
    allSchedules,
    earlyGraceMinutes
  );
  if (state.action !== 'start' || !state.enabled) {
    return {
      valid: false,
      error: state.reason || 'This workout cannot be started right now.',
    };
  }
  return { valid: true };
}

export function validateTraineeWorkoutComplete(
  schedule: WorkoutSchedule,
  logs: WorkoutLog[] = [],
  nowMs = Date.now(),
  allSchedules?: WorkoutSchedule[]
): { valid: boolean; error?: string } {
  if (schedule.status === 'completed') {
    return { valid: false, error: 'This workout is already completed.' };
  }
  if (schedule.status !== 'in_progress') {
    return {
      valid: false,
      error: 'Start the workout before marking it completed.',
    };
  }
  const resolved = resolveEffectiveScheduleStatus(schedule, logs, nowMs, allSchedules);
  if (resolved.status === 'missed' || resolved.status === 'excused') {
    return {
      valid: false,
      error: `Cannot complete a ${resolved.status} session without trainer override.`,
    };
  }
  return { valid: true };
}

export function canTraineeRequestExcuse(
  schedule: WorkoutSchedule,
  logs: WorkoutLog[] = [],
  nowMs = Date.now(),
  allSchedules?: WorkoutSchedule[]
): boolean {
  if (schedule.status !== 'scheduled') return false;
  const resolved = resolveEffectiveScheduleStatus(schedule, logs, nowMs, allSchedules);
  if (resolved.status !== 'scheduled') return false;
  if (resolved.endAtMs > 0 && nowMs > resolved.endAtMs) return false;
  return true;
}

export function validateTraineeExcuseRequest(
  schedule: WorkoutSchedule,
  logs: WorkoutLog[] = [],
  nowMs = Date.now(),
  allSchedules?: WorkoutSchedule[],
  reason?: string
): { valid: boolean; error?: string } {
  const trimmed = (reason ?? '').trim();
  if (trimmed.length < 3) {
    return {
      valid: false,
      error: 'Please enter a brief excuse reason (at least 3 characters).',
    };
  }

  const resolved = resolveEffectiveScheduleStatus(schedule, logs, nowMs, allSchedules);
  if (resolved.status === 'completed') {
    return {
      valid: false,
      error: 'Cannot request an excuse for a completed workout.',
    };
  }
  if (resolved.status === 'excused') {
    return {
      valid: false,
      error: 'An excuse has already been recorded for this session.',
    };
  }
  if (resolved.status === 'in_progress' || schedule.status === 'in_progress') {
    return {
      valid: false,
      error: 'Cannot request an excuse after the workout has already been started.',
    };
  }
  if (resolved.status === 'missed' || (resolved.endAtMs > 0 && nowMs > resolved.endAtMs)) {
    return {
      valid: false,
      error: `Cannot request an excuse after the scheduled session ended (${formatTime12Hour(schedule.endTime)}).`,
    };
  }
  return { valid: true };
}

export const TIME_COMPLETED_NOT_ENDED_LABEL = 'Time Completed — Session Not Ended';

export function isSessionTimeElapsedNotEnded(
  schedule: Pick<WorkoutSchedule, 'date' | 'startTime' | 'endTime' | 'startAtMs' | 'endAtMs'>,
  effectiveStatus: SessionStatus,
  nowMs = Date.now()
): boolean {
  if (effectiveStatus !== 'in_progress') return false;
  const { endAtMs } = getScheduleTimestampBounds(schedule as WorkoutSchedule);
  return endAtMs > 0 && nowMs > endAtMs;
}

export function getScheduleDisplayBadge(
  schedule: Pick<WorkoutSchedule, 'date' | 'startTime' | 'endTime' | 'startAtMs' | 'endAtMs'>,
  effectiveStatus: SessionStatus,
  nowMs = Date.now()
): { label: string; isTimeCompletedNotEnded: boolean } {
  if (isSessionTimeElapsedNotEnded(schedule, effectiveStatus, nowMs)) {
    return { label: TIME_COMPLETED_NOT_ENDED_LABEL, isTimeCompletedNotEnded: true };
  }
  const labels: Record<SessionStatus, string> = {
    scheduled: 'Scheduled',
    in_progress: 'In Progress',
    completed: 'Completed',
    missed: 'Missed',
    excused: 'Excused',
  };
  return { label: labels[effectiveStatus], isTimeCompletedNotEnded: false };
}

export function getSessionCountdown(
  schedule: WorkoutSchedule,
  logs: WorkoutLog[] = [],
  nowMs = Date.now(),
  allSchedules?: WorkoutSchedule[],
  earlyGraceMinutes = EARLY_CHECKIN_GRACE_MINUTES
): RoleAiAssistantCountdown {
  const resolved = resolveEffectiveScheduleStatus(schedule, logs, nowMs, allSchedules);
  const graceMs = Math.max(0, earlyGraceMinutes) * 60_000;
  const windowOpenMs = resolved.startAtMs > 0 ? resolved.startAtMs - graceMs : 0;
  const timeRange12h = formatTimeRange12Hour(schedule.startTime, schedule.endTime);
  const windowOpenLabel = windowOpenMs > 0 ? formatTime12Hour(new Date(windowOpenMs)) : '—';
  const startLabel = formatTime12Hour(schedule.startTime);
  const endLabel = formatTime12Hour(schedule.endTime);

  const secondsToStart =
    resolved.startAtMs > 0 ? Math.max(0, Math.round((resolved.startAtMs - nowMs) / 1000)) : null;
  const secondsToWindowOpen =
    windowOpenMs > 0 ? Math.max(0, Math.round((windowOpenMs - nowMs) / 1000)) : null;
  const secondsToEnd =
    resolved.endAtMs > 0 ? Math.max(0, Math.round((resolved.endAtMs - nowMs) / 1000)) : null;

  if (resolved.status === 'completed') {
    return {
      scheduleId: schedule.id,
      sessionTitle: schedule.sessionTitle,
      date: schedule.date,
      timeRange12h,
      phase: 'completed',
      statusLabel: 'Completed',
      secondsToStart: 0,
      secondsToWindowOpen: 0,
      secondsToEnd: 0,
      summary: `Completed (${timeRange12h}). Great consistency!`,
    };
  }

  if (resolved.status === 'excused') {
    return {
      scheduleId: schedule.id,
      sessionTitle: schedule.sessionTitle,
      date: schedule.date,
      timeRange12h,
      phase: 'excused',
      statusLabel: 'Excused',
      secondsToStart: 0,
      secondsToWindowOpen: 0,
      secondsToEnd: 0,
      summary: `Excused for ${timeRange12h}. No action required.`,
    };
  }

  if (schedule.status === 'in_progress') {
    const timeElapsed = Boolean(resolved.endAtMs > 0 && nowMs > resolved.endAtMs);
    return {
      scheduleId: schedule.id,
      sessionTitle: schedule.sessionTitle,
      date: schedule.date,
      timeRange12h,
      phase: 'in_progress',
      statusLabel: timeElapsed ? TIME_COMPLETED_NOT_ENDED_LABEL : 'In Progress',
      secondsToStart: 0,
      secondsToWindowOpen: 0,
      secondsToEnd,
      summary: timeElapsed
        ? `Scheduled time completed at ${endLabel}, but session has not ended yet — click Complete Workout when finished.`
        : `Session active · ${formatCountdownDuration(secondsToEnd ?? 0)} left until ${endLabel}.`,
    };
  }

  if (resolved.status === 'missed' || (resolved.endAtMs > 0 && nowMs > resolved.endAtMs)) {
    return {
      scheduleId: schedule.id,
      sessionTitle: schedule.sessionTitle,
      date: schedule.date,
      timeRange12h,
      phase: 'ended_missed',
      statusLabel: 'Missed',
      secondsToStart: 0,
      secondsToWindowOpen: 0,
      secondsToEnd: 0,
      summary: `Window ended at ${endLabel} without check-in.`,
    };
  }

  if (windowOpenMs > 0 && nowMs < windowOpenMs) {
    return {
      scheduleId: schedule.id,
      sessionTitle: schedule.sessionTitle,
      date: schedule.date,
      timeRange12h,
      phase: 'early_wait',
      statusLabel: 'Upcoming',
      secondsToStart,
      secondsToWindowOpen,
      secondsToEnd,
      summary: `Starts in ${formatCountdownDuration(secondsToStart ?? 0)} (${startLabel}). Check-in opens at ${windowOpenLabel}.`,
    };
  }

  return {
    scheduleId: schedule.id,
    sessionTitle: schedule.sessionTitle,
    date: schedule.date,
    timeRange12h,
    phase: 'check_in_open',
    statusLabel: 'Check-In Open',
    secondsToStart,
    secondsToWindowOpen: 0,
    secondsToEnd,
    summary:
      secondsToStart && secondsToStart > 0
        ? `Check-in open! Starts in ${formatCountdownDuration(secondsToStart)} (${timeRange12h}).`
        : `Check-in open until ${endLabel} (${formatCountdownDuration(secondsToEnd ?? 0)} left).`,
  };
}

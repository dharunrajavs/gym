import { CalendarX2, CheckCircle2, Play } from 'lucide-react';
import { useState } from 'react';
import type { WorkoutLog, WorkoutSchedule } from '../../types';
import { formatTimeRange12Hour } from '../../utils/formatters';
import {
  canTraineeRequestExcuse,
  getTraineeWorkoutActionState,
} from '../../utils/scheduleStatus';
import { Button } from './Button';
import { Textarea } from './Input';
import { Modal } from './Modal';

export interface TraineeWorkoutActionButtonProps {
  schedule: WorkoutSchedule;
  logs: WorkoutLog[];
  allSchedules?: WorkoutSchedule[];
  nowMs: number;
  loading?: boolean;
  size?: 'sm' | 'md';
  className?: string;
  onStart: (schedule: WorkoutSchedule) => void | Promise<void>;
  onComplete: (schedule: WorkoutSchedule) => void | Promise<void>;
  onExcuse?: (schedule: WorkoutSchedule, reason: string) => void | Promise<void>;
}

export function TraineeWorkoutActionButton({
  schedule,
  logs,
  allSchedules,
  nowMs,
  loading = false,
  size = 'sm',
  className = '',
  onStart,
  onComplete,
  onExcuse,
}: TraineeWorkoutActionButtonProps) {
  const [excuseOpen, setExcuseOpen] = useState(false);
  const [excuseReason, setExcuseReason] = useState('');
  const [excuseError, setExcuseError] = useState<string | null>(null);
  const [submittingExcuse, setSubmittingExcuse] = useState(false);

  const state = getTraineeWorkoutActionState(schedule, logs, nowMs, allSchedules);
  const showExcuse =
    Boolean(onExcuse) && canTraineeRequestExcuse(schedule, logs, nowMs, allSchedules);

  if (state.action === 'none' && !showExcuse) {
    return null;
  }

  const isStart = state.action === 'start';
  const isBlocked = !state.enabled;

  const handleExcuseSubmit = async () => {
    const trimmed = excuseReason.trim();
    if (trimmed.length < 3) {
      setExcuseError('Please enter a brief excuse reason (at least 3 characters).');
      return;
    }
    if (!onExcuse) return;
    setExcuseError(null);
    setSubmittingExcuse(true);
    try {
      await onExcuse(schedule, trimmed);
      setExcuseOpen(false);
      setExcuseReason('');
    } catch (err) {
      setExcuseError(err instanceof Error ? err.message : 'Unable to submit excuse.');
    } finally {
      setSubmittingExcuse(false);
    }
  };

  return (
    <div
      className={`inline-flex flex-wrap items-center gap-2 ${className}`}
      onClick={(e) => e.stopPropagation()}
    >
      {state.action !== 'none' && (
        <span
          title={isBlocked ? state.reason : undefined}
          className={isBlocked ? 'inline-block cursor-not-allowed' : 'inline-block'}
        >
          <Button
            type="button"
            size={size}
            variant={isStart ? 'primary' : 'secondary'}
            isLoading={loading}
            disabled={isBlocked || loading}
            className={isBlocked ? 'pointer-events-none' : undefined}
            leftIcon={
              isStart ? <Play className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />
            }
            onClick={() => {
              if (isStart) {
                void onStart(schedule);
              } else {
                void onComplete(schedule);
              }
            }}
          >
            {state.label}
          </Button>
        </span>
      )}

      {showExcuse && (
        <>
          <Button
            type="button"
            size={size}
            variant="outline"
            disabled={loading || submittingExcuse}
            leftIcon={<CalendarX2 className="h-3.5 w-3.5" />}
            onClick={() => {
              setExcuseError(null);
              setExcuseReason('');
              setExcuseOpen(true);
            }}
          >
            Request Excuse
          </Button>

          <Modal
            isOpen={excuseOpen}
            onClose={() => {
              if (!submittingExcuse) {
                setExcuseOpen(false);
                setExcuseError(null);
              }
            }}
            title="Request Session Excuse"
            size="sm"
          >
            <div className="space-y-4">
              <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-xs text-zinc-300 space-y-0.5">
                <p className="font-semibold text-zinc-100">{schedule.sessionTitle}</p>
                <p className="text-zinc-400 tabular-nums">
                  {schedule.date} • {formatTimeRange12Hour(schedule.startTime, schedule.endTime)}
                </p>
              </div>
              <Textarea
                label="Excuse reason"
                placeholder="e.g. Medical appointment, travel conflict, or illness"
                value={excuseReason}
                onChange={(e) => {
                  setExcuseReason(e.target.value);
                  if (excuseError) setExcuseError(null);
                }}
                error={excuseError ?? undefined}
                required
              />
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={submittingExcuse}
                  onClick={() => setExcuseOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  isLoading={submittingExcuse}
                  onClick={() => void handleExcuseSubmit()}
                >
                  Submit Excuse
                </Button>
              </div>
            </div>
          </Modal>
        </>
      )}
    </div>
  );
}

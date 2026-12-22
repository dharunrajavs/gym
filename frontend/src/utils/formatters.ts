import { addDays, format, isValid, parseISO } from 'date-fns';
import type {
  ApprovalStatus,
  FitnessGoalType,
  MealCategory,
  ReviewStatus,
  SessionStatus,
  UserRole,
  WorkoutLogStatus,
} from '../types';

export function getTodayIso(): string {
  return format(new Date(), 'yyyy-MM-dd');
}

export function addDaysIso(days: number, baseDate: Date = new Date()): string {
  return format(addDays(baseDate, days), 'yyyy-MM-dd');
}

export function formatDate(dateStr: string | undefined, pattern = 'MMM d, yyyy'): string {
  if (!dateStr) return '—';
  const parsed = parseISO(dateStr);
  if (!isValid(parsed)) {
    const fallback = new Date(dateStr);
    return isValid(fallback) ? format(fallback, pattern) : dateStr;
  }
  return format(parsed, pattern);
}

export function formatDateTime(dateStr: string | undefined): string {
  return formatDate(dateStr, 'MMM d, yyyy • h:mm a');
}

const TIME_12H_FORMATTER = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

export function formatTime12Hour(value: string | Date | undefined): string {
  if (value === undefined || value === null) return '—';

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '—' : TIME_12H_FORMATTER.format(value);
  }

  const trimmed = value.trim();
  if (!trimmed) return '—';

  // Match wall-clock HH:mm or HH:mm:ss directly so no timezone offset shifts occur.
  const clockMatch = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (clockMatch) {
    const hour = Number(clockMatch[1]);
    const minute = Number(clockMatch[2]);
    const second = clockMatch[3] ? Number(clockMatch[3]) : 0;
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59 && second >= 0 && second <= 59) {
      return TIME_12H_FORMATTER.format(new Date(2000, 0, 1, hour, minute, second));
    }
    return trimmed;
  }

  // Fallback for ISO strings / full datetime values.
  const parsed = parseISO(trimmed);
  if (isValid(parsed)) {
    return TIME_12H_FORMATTER.format(parsed);
  }
  const fallback = new Date(trimmed);
  return isValid(fallback) ? TIME_12H_FORMATTER.format(fallback) : trimmed;
}

export function formatTimeRange12Hour(
  start: string | Date | undefined,
  end: string | Date | undefined
): string {
  const startText = formatTime12Hour(start);
  const endText = formatTime12Hour(end);
  if (startText === '—' && endText === '—') return '—';
  if (endText === '—') return startText;
  if (startText === '—') return endText;
  return `${startText} – ${endText}`;
}

export function formatCountdownDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  if (safe < 60) return 'less than 1m';
  const days = Math.floor(safe / 86_400);
  const hours = Math.floor((safe % 86_400) / 3_600);
  const minutes = Math.floor((safe % 3_600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  return `${minutes}m`;
}

export function calculateBmi(weightKg: number, heightCm: number): number {
  if (weightKg <= 0 || heightCm <= 0) return 0;
  const heightM = heightCm / 100;
  return Number((weightKg / (heightM * heightM)).toFixed(1));
}

export function getBmiCategory(bmi: number): { label: string; tone: 'success' | 'warning' | 'error' | 'info' } {
  if (bmi <= 0) return { label: 'N/A', tone: 'info' };
  if (bmi < 18.5) return { label: 'Underweight', tone: 'warning' };
  if (bmi < 25) return { label: 'Normal', tone: 'success' };
  if (bmi < 30) return { label: 'Overweight', tone: 'warning' };
  return { label: 'Obese', tone: 'error' };
}

export const FITNESS_GOAL_LABELS: Record<FitnessGoalType, string> = {
  fat_loss: 'Fat Loss',
  muscle_gain: 'Muscle Gain',
  strength: 'Strength & Power',
  endurance: 'Cardio Endurance',
  flexibility: 'Mobility & Flexibility',
  general_fitness: 'General Wellness',
};

export const MEAL_CATEGORY_LABELS: Record<MealCategory, string> = {
  breakfast: 'Breakfast',
  morning_snack: 'Morning Snack',
  lunch: 'Lunch',
  evening_snack: 'Evening Snack',
  dinner: 'Dinner',
};

export const APPROVAL_STATUS_LABELS: Record<ApprovalStatus, string> = {
  draft: 'Draft',
  pending_review: 'Pending Review',
  approved: 'Approved',
  revision_requested: 'Revision Requested',
};

export const SESSION_STATUS_LABELS: Record<SessionStatus, string> = {
  scheduled: 'Scheduled',
  in_progress: 'In Progress',
  completed: 'Completed',
  missed: 'Missed',
  excused: 'Excused',
};

export const WORKOUT_LOG_STATUS_LABELS: Record<WorkoutLogStatus, string> = {
  completed: 'Completed',
  missed: 'Missed',
  excused: 'Excused',
  unreported: 'Unreported',
};

export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  pending: 'Pending',
  in_review: 'In Review',
  resolved: 'Resolved',
  follow_up_scheduled: 'Follow-Up Scheduled',
};

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Administrator',
  trainer: 'Trainer',
  trainee: 'Trainee',
  nutrition_professional: 'Nutrition Professional',
};

export function getInitials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export function generateTemporaryPassword(length = 12): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return `PT-${Array.from(bytes, (b) => chars[b % chars.length]).join('')}`;
}

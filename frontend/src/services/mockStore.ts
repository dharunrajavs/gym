import type {
  ActivityFeedItem,
  AiAlertRecord,
  AiAnalysisRecord,
  AiReviewActionRecord,
  AiReviewSuggestion,
  AuditLog,
  BodyMeasurement,
  FitnessGoal,
  MealLog,
  Notification,
  NutritionPlan,
  ProgressFeedback,
  ReviewDecisionAction,
  ReviewFlag,
  Trainee,
  Trainer,
  User,
  WorkoutLog,
  WorkoutPlan,
  WorkoutSchedule,
} from '../types';
import {
  DEMO_ADMIN,
  INITIAL_ACTIVITY_FEED,
  INITIAL_AUDIT_LOGS,
  INITIAL_FEEDBACK,
  INITIAL_FITNESS_GOALS,
  INITIAL_MEAL_LOGS,
  INITIAL_MEASUREMENTS,
  INITIAL_NOTIFICATIONS,
  INITIAL_NUTRITION_PLANS,
  INITIAL_SCHEDULES,
  INITIAL_TRAINEES,
  INITIAL_TRAINERS,
  INITIAL_WORKOUT_LOGS,
  INITIAL_WORKOUT_PLANS,
} from './mockData';

const STORAGE_KEY = 'pulsetrack_mock_db_v2';
export const MOCK_DB_UPDATED_EVENT = 'pulsetrack:mock-db-updated';

function normalizeTraineeLink(t: Trainee): Trainee {
  const linkedTrainerId = t.assignedTrainerId || t.trainerId || '';
  return {
    ...t,
    uid: t.uid || t.id,
    userId: t.userId || t.id,
    assignedTrainerId: linkedTrainerId,
    trainerId: linkedTrainerId,
  };
}

function normalizeUserLink<T extends User>(u: T): T {
  return {
    ...u,
    uid: u.uid || u.id,
    userId: u.userId || u.id,
  };
}

export interface MockDatabase {
  admin: User;
  trainers: Trainer[];
  trainees: Trainee[];
  fitnessGoals: FitnessGoal[];
  workoutPlans: WorkoutPlan[];
  nutritionPlans: NutritionPlan[];
  schedules: WorkoutSchedule[];
  workoutLogs: WorkoutLog[];
  mealLogs: MealLog[];
  measurements: BodyMeasurement[];
  feedback: ProgressFeedback[];
  notifications: Notification[];
  reviewFlags: ReviewFlag[];
  aiAnalysisResults: AiAnalysisRecord[];
  aiAlerts: AiAlertRecord[];
  reviewSuggestions: AiReviewSuggestion[];
  reviewActions: AiReviewActionRecord[];
  auditLogs: AuditLog[];
  activityFeed: ActivityFeedItem[];
}

function createInitialDb(): MockDatabase {
  return {
    admin: structuredClone(DEMO_ADMIN),
    trainers: structuredClone(INITIAL_TRAINERS),
    trainees: structuredClone(INITIAL_TRAINEES),
    fitnessGoals: structuredClone(INITIAL_FITNESS_GOALS),
    workoutPlans: structuredClone(INITIAL_WORKOUT_PLANS),
    nutritionPlans: structuredClone(INITIAL_NUTRITION_PLANS),
    schedules: structuredClone(INITIAL_SCHEDULES),
    workoutLogs: structuredClone(INITIAL_WORKOUT_LOGS),
    mealLogs: structuredClone(INITIAL_MEAL_LOGS),
    measurements: structuredClone(INITIAL_MEASUREMENTS),
    feedback: structuredClone(INITIAL_FEEDBACK),
    notifications: structuredClone(INITIAL_NOTIFICATIONS),
    reviewFlags: [],
    aiAnalysisResults: [],
    aiAlerts: [],
    reviewSuggestions: [],
    reviewActions: [],
    auditLogs: structuredClone(INITIAL_AUDIT_LOGS),
    activityFeed: structuredClone(INITIAL_ACTIVITY_FEED),
  };
}

export function getMockDb(): MockDatabase {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const initial = createInitialDb();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
      return initial;
    }
    const parsed = JSON.parse(raw) as Partial<MockDatabase>;
    const fallback = createInitialDb();
    return {
      ...fallback,
      ...parsed,
      admin: normalizeUserLink(parsed.admin ?? fallback.admin),
      trainers: (parsed.trainers ?? fallback.trainers).map(normalizeUserLink),
      trainees: (parsed.trainees ?? fallback.trainees).map(normalizeTraineeLink),
      fitnessGoals:
        parsed.fitnessGoals && parsed.fitnessGoals.length > 0
          ? parsed.fitnessGoals
          : fallback.fitnessGoals,
      mealLogs:
        parsed.mealLogs && parsed.mealLogs.length > 0 ? parsed.mealLogs : fallback.mealLogs,
      reviewFlags: parsed.reviewFlags ?? [],
      notifications: (parsed.notifications ?? fallback.notifications).map((n) => {
        if (n.id === 'notif-1' && n.userId === 'all') {
          return { ...n, userId: 'trainer-1' };
        }
        if (n.id === 'notif-3' && n.userId === 'all') {
          return { ...n, userId: 'trainee-1' };
        }
        return n;
      }),
      aiAnalysisResults: parsed.aiAnalysisResults ?? [],
      aiAlerts: parsed.aiAlerts ?? [],
      reviewSuggestions: parsed.reviewSuggestions ?? [],
      reviewActions: parsed.reviewActions ?? [],
      auditLogs:
        parsed.auditLogs && parsed.auditLogs.length > 0
          ? parsed.auditLogs
          : fallback.auditLogs,
    };
  } catch {
    const initial = createInitialDb();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
    return initial;
  }
}

export function saveMockDb(db: MockDatabase): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(MOCK_DB_UPDATED_EVENT));
  }
}

export function subscribeMockDb(onUpdate: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const handleStorage = (event: StorageEvent) => {
    if (!event.key || event.key === STORAGE_KEY) {
      onUpdate();
    }
  };
  const handleLocal = () => {
    onUpdate();
  };
  window.addEventListener('storage', handleStorage);
  window.addEventListener(MOCK_DB_UPDATED_EVENT, handleLocal);
  return () => {
    window.removeEventListener('storage', handleStorage);
    window.removeEventListener(MOCK_DB_UPDATED_EVENT, handleLocal);
  };
}

export function resetMockDb(): MockDatabase {
  const fresh = createInitialDb();
  saveMockDb(fresh);
  return fresh;
}

export function decideReviewFlag(params: {
  flagId: string;
  action: ReviewDecisionAction;
  actorName: string;
  actorRole: string;
  actorUid?: string;
  decisionReason: string;
  updatedNotes?: string;
  changeSummary?: string;
}): MockDatabase {
  const db = getMockDb();
  const nowIso = new Date().toISOString();
  const flag = db.reviewFlags.find((item) => item.id === params.flagId);
  if (!flag) {
    return db;
  }

  const trainee = db.trainees.find((t) => t.id === flag.traineeId);
  const plan = trainee?.currentWorkoutPlanId
    ? db.workoutPlans.find((p) => p.id === trainee.currentWorkoutPlanId)
    : undefined;

  let resultingPlanVersion: number | undefined = plan?.version;

  if ((params.action === 'accept' || params.action === 'edit') && plan) {
    const nextVersion = plan.version + 1;
    resultingPlanVersion = nextVersion;
    const summary =
      params.changeSummary?.trim() ||
      (params.action === 'accept'
        ? `Accepted review suggestion (${flag.category}): ${params.decisionReason}`
        : `Edited plan after review (${flag.category}): ${params.decisionReason}`);

    plan.version = nextVersion;
    plan.updatedAt = nowIso;
    plan.updatedBy = params.actorName;
    if (params.updatedNotes !== undefined) {
      plan.notes = params.updatedNotes;
    }
    plan.versionHistory.push({
      id: generateId('wpv'),
      planId: plan.id,
      version: nextVersion,
      updatedAt: nowIso,
      updatedBy: params.actorName,
      changeSummary: summary,
    });
  }

  flag.status =
    params.action === 'accept'
      ? 'accepted'
      : params.action === 'edit'
        ? 'edited'
        : 'rejected';
  flag.decision = params.action;
  flag.decisionReason = params.decisionReason;
  flag.reviewedAt = nowIso;
  flag.reviewedBy = params.actorName;
  flag.resultingPlanVersion = resultingPlanVersion;

  const auditEntry: AuditLog = {
    id: generateId('audit'),
    action: `review_flag_${params.action}`,
    actorUid: params.actorUid ?? 'trainer-1',
    actorRole: params.actorRole,
    targetCollection: plan ? 'workoutPlans' : 'reviewFlags',
    targetId: plan ? plan.id : flag.id,
    summary:
      params.action === 'reject'
        ? `Rejected review flag for ${flag.traineeName}; kept active plan at v${plan?.version ?? 1}. Reason: ${params.decisionReason}`
        : `${params.action === 'accept' ? 'Accepted' : 'Edited'} review flag for ${flag.traineeName}; plan updated to v${resultingPlanVersion ?? 1}. Reason: ${params.decisionReason}`,
    metadata: {
      flagId: flag.id,
      traineeId: flag.traineeId,
      decision: params.action,
      resultingPlanVersion,
    },
    createdAt: nowIso,
  };

  db.auditLogs.unshift(auditEntry);
  db.activityFeed.unshift({
    id: generateId('act'),
    actorName: params.actorName,
    actorRole: 'trainer',
    action:
      params.action === 'reject'
        ? 'rejected review flag for'
        : `${params.action === 'accept' ? 'accepted' : 'edited'} review flag for`,
    target: `${flag.traineeName} (${flag.periodLabel})`,
    timestamp: nowIso,
    category: 'plan',
  });

  saveMockDb(db);
  return db;
}

export function simulateLatency<T>(payload: T, delayMs = 220): Promise<T> {
  return new Promise((resolve) => {
    window.setTimeout(() => resolve(payload), delayMs);
  });
}

export function generateId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
import { format, isValid, parseISO, startOfWeek } from 'date-fns';
import type {
  AccountStatus,
  ActivityFeedItem,
  ApiResult,
  ApprovalStatus,
  AuditLog,
  AuthSession,
  BodyMeasurement,
  FitnessGoal,
  FollowUpRecord,
  MealLog,
  Notification,
  NutritionPlan,
  ProgressFeedback,
  ReviewStatus,
  SessionStatus,
  Trainee,
  Trainer,
  User,
  UserPreferences,
  UserRole,
  WorkoutLog,
  WorkoutPlan,
  WorkoutSchedule,
} from '../types';
import { calculateBmi, formatTimeRange12Hour, normalizePhoneNumber } from '../utils/formatters';
import {
  normalizeTraineeEmail,
  resolveEffectiveScheduleStatus,
  validateScheduleSlot,
  validateStatusTransition,
  validateTraineeExcuseRequest,
  validateTraineeWorkoutComplete,
  validateTraineeWorkoutStart,
} from '../utils/scheduleStatus';
import { getStoredSessionRaw } from './apiClient';
import { IS_MOCK_DATA_MODE } from './firebase';
import {
  firebaseAuditService,
  firebaseAuthService,
  firebaseFeedbackService,
  firebaseFitnessGoalService,
  firebaseMealLogService,
  firebaseMeasurementService,
  firebaseNotificationService,
  firebaseNutritionPlanService,
  firebaseScheduleService,
  firebaseTraineeService,
  firebaseTrainerService,
  firebaseUserAdminService,
  firebaseWorkoutLogService,
  firebaseWorkoutPlanService,
  resolveCurrentFirebaseUser,
} from './firebaseService';
import type { StaffProvisionPayload } from './firebaseService';
import { TRAINEE_GROWTH_SERIES, WEEKLY_COMPLETION_SERIES } from './mockData';
import {
  generateId,
  getMockDb,
  resetMockDb,
  saveMockDb,
  simulateLatency,
  subscribeMockDb,
} from './mockStore';

function mockResult<T>(data: T, message?: string): ApiResult<T> {
  return {
    data,
    isSampleData: true,
    source: 'mock',
    message,
  };
}

function firebaseResult<T>(data: T): ApiResult<T> {
  return {
    data,
    isSampleData: false,
    source: 'firebase',
  };
}

async function getFirebaseCaller(): Promise<{ uid: string; role: UserRole }> {
  const session = await resolveCurrentFirebaseUser();
  if (!session) {
    throw new Error('Authentication required. Please sign in.');
  }
  return { uid: session.user.id, role: session.user.role };
}

// ---------------------------------------------------------------------------
// Authentication & Profile
// ---------------------------------------------------------------------------

export interface LoginPayload {
  email: string;
  password: string;
  rememberMe?: boolean;
}

export const authService = {
  async login(payload: LoginPayload): Promise<ApiResult<AuthSession>> {
    if (!IS_MOCK_DATA_MODE) {
      const session = await firebaseAuthService.login(
        payload.email,
        payload.password,
        payload.rememberMe ?? true
      );
      return firebaseResult(session);
    }

    const db = getMockDb();
    const emailLower = normalizeTraineeEmail(payload.email);
    const allUsers: User[] = [db.admin, ...db.trainers, ...db.trainees];
    const matched = allUsers.find(
      (u) => normalizeTraineeEmail(u.email) === emailLower
    );

    if (!matched || payload.password.length < 6) {
      await simulateLatency(null, 260);
      throw new Error(
        'Invalid email or password. Use a Demo Quick-Login role or enter a demo account email with at least 6 characters.'
      );
    }

    if (matched.status === 'inactive') {
      await simulateLatency(null, 220);
      throw new Error('This account is currently inactive. Contact an administrator.');
    }

    const session: AuthSession = {
      user: matched,
      token: `demo-token-${matched.role}-${matched.id}`,
      isDemoMode: true,
    };
    return simulateLatency(
      mockResult(session, 'Signed in via frontend demo mode (not real backend security).')
    );
  },

  async demoLogin(role: UserRole, specificUserId?: string): Promise<ApiResult<AuthSession>> {
    if (!IS_MOCK_DATA_MODE) {
      throw new Error('Demo quick-login is disabled when Firebase backend mode is active.');
    }

    const db = getMockDb();
    let user: User = db.admin;
    if (role === 'trainer') {
      user =
        (specificUserId ? db.trainers.find((t) => t.id === specificUserId) : undefined) ??
        db.trainers.find(
          (t) =>
            t.id === 'trainer-1' || t.email.trim().toLowerCase() === 'trainer@pulsetrack.demo'
        ) ??
        db.trainers[0];
    }
    if (role === 'trainee') {
      user =
        (specificUserId ? db.trainees.find((t) => t.id === specificUserId) : undefined) ??
        db.trainees.find(
          (t) =>
            t.id === 'trainee-1' || t.email.trim().toLowerCase() === 'trainee@pulsetrack.demo'
        ) ??
        db.trainees[0];
    }

    const session: AuthSession = {
      user,
      token: `demo-token-${role}-${user.id}`,
      isDemoMode: true,
    };
    return simulateLatency(
      mockResult(session, 'Demo login active for frontend testing only.')
    );
  },

  async loginWithGoogle(
    rememberMe = true,
    roleHint: UserRole = 'trainee'
  ): Promise<ApiResult<AuthSession>> {
    if (!IS_MOCK_DATA_MODE) {
      const session = await firebaseAuthService.loginWithGoogle(rememberMe);
      return firebaseResult(session);
    }

    const db = getMockDb();
    let user: User =
      db.trainees.find(
        (t) => t.id === 'trainee-1' || t.email.trim().toLowerCase() === 'trainee@pulsetrack.demo'
      ) ?? db.trainees[0];
    if (roleHint === 'admin') user = db.admin;
    if (roleHint === 'trainer') {
      user =
        db.trainers.find(
          (t) =>
            t.id === 'trainer-1' || t.email.trim().toLowerCase() === 'trainer@pulsetrack.demo'
        ) ?? db.trainers[0];
    }

    const session: AuthSession = {
      user,
      token: `demo-google-token-${user.role}-${user.id}`,
      isDemoMode: true,
    };
    return simulateLatency(
      mockResult(session, 'Simulated Google sign-in in frontend mock mode.')
    );
  },

  async logout(): Promise<void> {
    if (!IS_MOCK_DATA_MODE) {
      await firebaseAuthService.logout();
    }
  },

  async sendPasswordReset(email: string): Promise<ApiResult<{ sent: boolean }>> {
    if (!IS_MOCK_DATA_MODE) {
      await firebaseAuthService.sendPasswordReset(email);
      return firebaseResult({ sent: true });
    }
    return simulateLatency(
      mockResult({ sent: true }, 'Password reset simulated in mock mode.')
    );
  },

  async updateProfile(
    userId: string,
    updates: Partial<Pick<User, 'name' | 'phone' | 'email'>>
  ): Promise<ApiResult<User>> {
    if (!IS_MOCK_DATA_MODE) {
      const updated = await firebaseAuthService.updateProfile(userId, {
        name: updates.name,
        phone: updates.phone,
      });
      return firebaseResult(updated);
    }

    const db = getMockDb();
    if (db.admin.id === userId) {
      db.admin = { ...db.admin, ...updates };
      saveMockDb(db);
      return simulateLatency(mockResult(db.admin));
    }
    const tIdx = db.trainers.findIndex((t) => t.id === userId);
    if (tIdx >= 0) {
      db.trainers[tIdx] = { ...db.trainers[tIdx], ...updates };
      saveMockDb(db);
      return simulateLatency(mockResult(db.trainers[tIdx]));
    }
    const mIdx = db.trainees.findIndex((t) => t.id === userId);
    if (mIdx >= 0) {
      db.trainees[mIdx] = { ...db.trainees[mIdx], ...updates };
      saveMockDb(db);
      return simulateLatency(mockResult(db.trainees[mIdx]));
    }
    throw new Error('User profile not found.');
  },

  async updatePreferences(
    userId: string,
    preferences: UserPreferences
  ): Promise<ApiResult<UserPreferences>> {
    if (!IS_MOCK_DATA_MODE) {
      const saved = await firebaseAuthService.updatePreferences(userId, preferences);
      return firebaseResult(saved);
    }

    const db = getMockDb();
    if (db.admin.id === userId) {
      db.admin.preferences = preferences;
    } else {
      const tr = db.trainers.find((t) => t.id === userId);
      if (tr) tr.preferences = preferences;
      const te = db.trainees.find((t) => t.id === userId);
      if (te) te.preferences = preferences;
    }
    saveMockDb(db);
    return simulateLatency(mockResult(preferences));
  },

  async changePassword(
    _userId: string,
    currentPassword: string,
    newPassword: string
  ): Promise<ApiResult<{ changed: boolean }>> {
    if (!IS_MOCK_DATA_MODE) {
      await firebaseAuthService.changePassword(currentPassword, newPassword);
      return firebaseResult({ changed: true });
    }

    if (currentPassword.length < 6) {
      await simulateLatency(null, 200);
      throw new Error('Current password must be at least 6 characters.');
    }
    return simulateLatency(
      mockResult({ changed: true }, 'Password change simulated in demo mode.')
    );
  },

  resetDemoDatabase(): void {
    resetMockDb();
  },
};

// ---------------------------------------------------------------------------
// Trainees
// ---------------------------------------------------------------------------

export type CreateTraineeInput = Omit<
  Trainee,
  'id' | 'role' | 'createdAt' | 'currentWeightKg' | 'assignedTrainerName' | 'status'
> & {
  status?: AccountStatus;
  password?: string;
};

export const traineeService = {
  async list(): Promise<ApiResult<Trainee[]>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const list = await firebaseTraineeService.list(caller.role, caller.uid);
      return firebaseResult(list);
    }

    const db = getMockDb();
    const enriched = db.trainees.map((t) => ({
      ...t,
      assignedTrainerName:
        db.trainers.find((tr) => tr.id === t.assignedTrainerId)?.name ??
        t.assignedTrainerName ??
        'Unassigned',
    }));
    return simulateLatency(mockResult(enriched));
  },

  async getById(id: string): Promise<ApiResult<Trainee>> {
    if (!IS_MOCK_DATA_MODE) {
      const found = await firebaseTraineeService.getById(id);
      return firebaseResult(found);
    }

    const db = getMockDb();
    const caller = getMockCaller();
    const callerEmail =
      caller.id && caller.id === id
        ? (() => {
            const raw = getStoredSessionRaw();
            if (!raw) return '';
            try {
              const parsed = JSON.parse(raw) as { user?: { email?: string } };
              return normalizeTraineeEmail(parsed.user?.email);
            } catch {
              return '';
            }
          })()
        : '';
    const found =
      db.trainees.find((t) => t.id === id || t.uid === id || t.userId === id) ??
      (callerEmail
        ? db.trainees.find((t) => normalizeTraineeEmail(t.email) === callerEmail)
        : undefined);
    if (!found) {
      await simulateLatency(null, 150);
      throw new Error('Trainee record was not found.');
    }
    const trainer = db.trainers.find((tr) => tr.id === found.assignedTrainerId);
    return simulateLatency(
      mockResult({
        ...found,
        assignedTrainerName: trainer?.name ?? found.assignedTrainerName ?? 'Unassigned',
      })
    );
  },

  async create(input: CreateTraineeInput): Promise<ApiResult<Trainee>> {
    if (!IS_MOCK_DATA_MODE) {
      const created = await firebaseTraineeService.create(input);
      return firebaseResult(created);
    }

    const db = getMockDb();
    const normalizedEmail = input.email.trim().toLowerCase();
    const existingEmails = new Set(
      [db.admin, ...db.trainers, ...db.trainees].map((u) => u.email.trim().toLowerCase())
    );
    if (existingEmails.has(normalizedEmail)) {
      await simulateLatency(null, 150);
      throw new Error('An account with this email address already exists.');
    }

    const trainer = db.trainers.find((tr) => tr.id === input.assignedTrainerId);
    if (input.assignedTrainerId && !trainer) {
      await simulateLatency(null, 150);
      throw new Error('Selected trainer account was not found. Please pick an active trainer.');
    }

    const id = generateId('trainee');
    const now = new Date().toISOString();
    const created: Trainee = {
      ...input,
      id,
      uid: id,
      userId: id,
      email: normalizedEmail,
      phone: input.phone ? normalizePhoneNumber(input.phone) : '',
      role: 'trainee',
      status: input.status ?? 'active',
      currentWeightKg: input.initialWeightKg,
      assignedTrainerId: input.assignedTrainerId,
      trainerId: input.assignedTrainerId,
      assignedTrainerName: trainer?.name ?? 'Unassigned',
      createdAt: now,
      updatedAt: now,
    };

    db.trainees.unshift(created);
    db.activityFeed.unshift({
      id: generateId('act'),
      actorName: created.name,
      actorRole: 'trainee',
      action: 'registered and assigned to',
      target: `${created.assignedTrainerName} (${created.fitnessGoal.replace('_', ' ')})`,
      timestamp: created.createdAt,
      category: 'registration',
    });
    saveMockDb(db);
    return simulateLatency(mockResult(created));
  },

  async update(id: string, updates: Partial<Trainee>): Promise<ApiResult<Trainee>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const updated = await firebaseTraineeService.update(id, updates, caller.uid);
      return firebaseResult(updated);
    }

    const db = getMockDb();
    const idx = db.trainees.findIndex((t) => t.id === id);
    if (idx < 0) throw new Error('Trainee not found.');

    if (updates.email !== undefined) {
      const normalizedEmail = updates.email.trim().toLowerCase();
      const collision = [
        db.admin,
        ...db.trainers,
        ...db.trainees.filter((t) => t.id !== id),
      ].some((u) => u.email.trim().toLowerCase() === normalizedEmail);
      if (collision) {
        throw new Error('Another account already uses this email address.');
      }
    }

    const nextTrainerId =
      updates.assignedTrainerId ?? updates.trainerId ?? db.trainees[idx].assignedTrainerId;
    const trainer = db.trainers.find((tr) => tr.id === nextTrainerId);
    if (
      (updates.assignedTrainerId !== undefined || updates.trainerId !== undefined) &&
      nextTrainerId &&
      !trainer
    ) {
      throw new Error('Selected trainer account was not found. Please pick an active trainer.');
    }
    const existing = db.trainees[idx];
    db.trainees[idx] = {
      ...existing,
      ...updates,
      id: existing.id,
      uid: existing.uid || existing.id,
      userId: existing.userId || existing.id,
      ...(updates.email !== undefined ? { email: updates.email.trim().toLowerCase() } : {}),
      ...(updates.phone !== undefined
        ? { phone: updates.phone ? normalizePhoneNumber(updates.phone) : '' }
        : {}),
      assignedTrainerId: nextTrainerId,
      trainerId: nextTrainerId,
      assignedTrainerName: trainer?.name ?? existing.assignedTrainerName,
      updatedAt: new Date().toISOString(),
    };
    saveMockDb(db);
    return simulateLatency(mockResult(db.trainees[idx]));
  },

  async setStatus(id: string, status: AccountStatus): Promise<ApiResult<Trainee>> {
    if (!IS_MOCK_DATA_MODE) {
      const updated = await firebaseTraineeService.setStatus(id, status);
      return firebaseResult(updated);
    }
    return this.update(id, { status });
  },
};

// ---------------------------------------------------------------------------
// Trainers (Admin)
// ---------------------------------------------------------------------------

export type CreateTrainerInput = Omit<Trainer, 'id' | 'role' | 'createdAt'> & {
  password?: string;
};

export const trainerService = {
  async list(): Promise<ApiResult<Trainer[]>> {
    if (!IS_MOCK_DATA_MODE) {
      const list = await firebaseTrainerService.list();
      return firebaseResult(list);
    }

    const db = getMockDb();
    return simulateLatency(mockResult(db.trainers));
  },

  async create(input: CreateTrainerInput): Promise<ApiResult<Trainer>> {
    if (!IS_MOCK_DATA_MODE) {
      const created = await firebaseTrainerService.create(input);
      return firebaseResult(created);
    }

    const db = getMockDb();
    const created: Trainer = {
      ...input,
      id: generateId('trainer'),
      role: 'trainer',
      createdAt: new Date().toISOString(),
    };
    db.trainers.unshift(created);
    saveMockDb(db);
    return simulateLatency(mockResult(created));
  },

  async update(id: string, updates: Partial<Trainer>): Promise<ApiResult<Trainer>> {
    if (!IS_MOCK_DATA_MODE) {
      const updated = await firebaseTrainerService.update(id, updates);
      return firebaseResult(updated);
    }

    const db = getMockDb();
    const idx = db.trainers.findIndex((t) => t.id === id);
    if (idx < 0) throw new Error('Trainer not found.');
    db.trainers[idx] = { ...db.trainers[idx], ...updates };
    saveMockDb(db);
    return simulateLatency(mockResult(db.trainers[idx]));
  },
};

// ---------------------------------------------------------------------------
// Fitness Goals
// ---------------------------------------------------------------------------

export const fitnessGoalService = {
  async list(traineeId?: string): Promise<ApiResult<FitnessGoal[]>> {
    if (!IS_MOCK_DATA_MODE) {
      const goals = await firebaseFitnessGoalService.list(traineeId);
      return firebaseResult(goals);
    }
    const db = getMockDb();
    const list = traineeId
      ? db.fitnessGoals.filter((g) => g.traineeId === traineeId)
      : db.fitnessGoals;
    return simulateLatency(mockResult(list));
  },

  async create(input: Omit<FitnessGoal, 'id'>): Promise<ApiResult<FitnessGoal>> {
    if (!IS_MOCK_DATA_MODE) {
      const created = await firebaseFitnessGoalService.create(input);
      return firebaseResult(created);
    }
    const db = getMockDb();
    const created: FitnessGoal = { ...input, id: generateId('goal') };
    db.fitnessGoals.unshift(created);
    saveMockDb(db);
    return simulateLatency(mockResult(created));
  },
};

// ---------------------------------------------------------------------------
// Workout Plans
// ---------------------------------------------------------------------------

export type CreateWorkoutPlanInput = Omit<
  WorkoutPlan,
  'id' | 'version' | 'versionHistory' | 'isActive'
>;

export const workoutPlanService = {
  async list(): Promise<ApiResult<WorkoutPlan[]>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const list = await firebaseWorkoutPlanService.list(caller.role, caller.uid);
      return firebaseResult(list);
    }
    const db = getMockDb();
    return simulateLatency(mockResult(db.workoutPlans));
  },

  subscribe(
    onData: (plans: WorkoutPlan[]) => void,
    onError?: (err: Error) => void
  ): () => void {
    if (!IS_MOCK_DATA_MODE) {
      let cancelled = false;
      let unsubscribeFn: (() => void) | null = null;
      getFirebaseCaller()
        .then((caller) => {
          if (cancelled) return;
          unsubscribeFn = firebaseWorkoutPlanService.subscribe(
            caller.role,
            caller.uid,
            onData,
            onError
          );
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            onError?.(err instanceof Error ? err : new Error('Failed to sync workout plans.'));
          }
        });
      return () => {
        cancelled = true;
        unsubscribeFn?.();
      };
    }

    return subscribeMockDb(() => {
      onData(getMockDb().workoutPlans);
    });
  },

  async create(input: CreateWorkoutPlanInput): Promise<ApiResult<WorkoutPlan>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const created = await firebaseWorkoutPlanService.create(input, caller.uid);
      return firebaseResult(created);
    }
    const db = getMockDb();
    const created: WorkoutPlan = {
      ...input,
      id: generateId('wp'),
      version: 1,
      isActive: true,
      versionHistory: [
        {
          version: 1,
          updatedAt: new Date().toISOString(),
          updatedBy: input.createdBy,
          changeSummary: 'Initial workout plan created.',
        },
      ],
    };
    db.workoutPlans.unshift(created);
    saveMockDb(db);
    return simulateLatency(mockResult(created));
  },

  async update(
    id: string,
    updates: Partial<WorkoutPlan>,
    updatedBy = 'System',
    changeSummary = 'Updated plan details'
  ): Promise<ApiResult<WorkoutPlan>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const updated = await firebaseWorkoutPlanService.update(
        id,
        updates,
        updatedBy,
        changeSummary,
        caller.uid
      );
      return firebaseResult(updated);
    }
    const db = getMockDb();
    const idx = db.workoutPlans.findIndex((p) => p.id === id);
    if (idx < 0) throw new Error('Workout plan not found.');
    const prev = db.workoutPlans[idx];
    const nextVersion = prev.version + 1;
    db.workoutPlans[idx] = {
      ...prev,
      ...updates,
      version: nextVersion,
      versionHistory: [
        ...prev.versionHistory,
        {
          version: nextVersion,
          updatedAt: new Date().toISOString(),
          updatedBy,
          changeSummary,
        },
      ],
    };
    saveMockDb(db);
    return simulateLatency(mockResult(db.workoutPlans[idx]));
  },

  async assignToTrainees(planId: string, traineeIds: string[]): Promise<ApiResult<WorkoutPlan>> {
    if (!IS_MOCK_DATA_MODE) {
      const updated = await firebaseWorkoutPlanService.assignToTrainees(planId, traineeIds);
      return firebaseResult(updated);
    }
    const db = getMockDb();
    const idx = db.workoutPlans.findIndex((p) => p.id === planId);
    if (idx < 0) throw new Error('Workout plan not found.');
    const prevAssigned = new Set(db.workoutPlans[idx].assignedTraineeIds);
    const matchedIds = new Set<string>();
    const canonicalIds: string[] = [];
    for (const rawId of traineeIds.filter(Boolean)) {
      const trainee = db.trainees.find(
        (t) => t.id === rawId || t.uid === rawId || t.userId === rawId
      );
      const canonical = trainee?.id || trainee?.uid || rawId;
      if (!matchedIds.has(canonical)) {
        matchedIds.add(canonical);
        canonicalIds.push(canonical);
      }
    }
    db.workoutPlans[idx].assignedTraineeIds = canonicalIds;
    db.trainees = db.trainees.map((t) => {
      const isAssigned = [t.id, t.uid, t.userId].some(
        (candidate) => Boolean(candidate && matchedIds.has(candidate))
      );
      if (isAssigned) {
        return { ...t, currentWorkoutPlanId: planId };
      }
      if (t.currentWorkoutPlanId === planId && !isAssigned) {
        return { ...t, currentWorkoutPlanId: undefined };
      }
      return t;
    });
    const now = new Date().toISOString();
    for (const tid of canonicalIds) {
      if (!prevAssigned.has(tid)) {
        db.notifications.unshift({
          id: generateId('notif'),
          userId: tid,
          title: 'Workout plan assigned',
          message: `You were assigned "${db.workoutPlans[idx].name}".`,
          type: 'info',
          isRead: false,
          createdAt: now,
          link: '/trainee/workouts',
        });
      }
    }
    saveMockDb(db);
    return simulateLatency(mockResult(db.workoutPlans[idx]));
  },

  async setApprovalStatus(
    planId: string,
    approvalStatus: ApprovalStatus,
    approvedBy: string
  ): Promise<ApiResult<WorkoutPlan>> {
    if (!IS_MOCK_DATA_MODE) {
      const updated = await firebaseWorkoutPlanService.setApprovalStatus(planId, approvalStatus);
      return firebaseResult(updated);
    }
    return this.update(
      planId,
      {
        approvalStatus,
        approvedBy: approvalStatus === 'approved' ? approvedBy : undefined,
        approvedAt: approvalStatus === 'approved' ? new Date().toISOString() : undefined,
      },
      approvedBy,
      `Approval status changed to ${approvalStatus.replace('_', ' ')}`
    );
  },
};

// ---------------------------------------------------------------------------
// Nutrition Plans
// ---------------------------------------------------------------------------

export type CreateNutritionPlanInput = Omit<NutritionPlan, 'id' | 'updatedAt'>;

export const nutritionPlanService = {
  async list(): Promise<ApiResult<NutritionPlan[]>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const list = await firebaseNutritionPlanService.list(caller.role, caller.uid);
      return firebaseResult(list);
    }
    const db = getMockDb();
    return simulateLatency(mockResult(db.nutritionPlans));
  },

  subscribe(
    onData: (plans: NutritionPlan[]) => void,
    onError?: (err: Error) => void
  ): () => void {
    if (!IS_MOCK_DATA_MODE) {
      let cancelled = false;
      let unsubscribeFn: (() => void) | null = null;
      getFirebaseCaller()
        .then((caller) => {
          if (cancelled) return;
          unsubscribeFn = firebaseNutritionPlanService.subscribe(
            caller.role,
            caller.uid,
            onData,
            onError
          );
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            onError?.(err instanceof Error ? err : new Error('Failed to sync nutrition plans.'));
          }
        });
      return () => {
        cancelled = true;
        unsubscribeFn?.();
      };
    }

    return subscribeMockDb(() => {
      onData(getMockDb().nutritionPlans);
    });
  },

  async create(input: CreateNutritionPlanInput): Promise<ApiResult<NutritionPlan>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const created = await firebaseNutritionPlanService.create(input, caller.uid);
      return firebaseResult(created);
    }
    const db = getMockDb();
    const created: NutritionPlan = {
      ...input,
      id: generateId('np'),
      updatedAt: new Date().toISOString(),
    };
    db.nutritionPlans.unshift(created);
    saveMockDb(db);
    return simulateLatency(mockResult(created));
  },

  async update(id: string, updates: Partial<NutritionPlan>): Promise<ApiResult<NutritionPlan>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const updated = await firebaseNutritionPlanService.update(id, updates, caller.uid);
      return firebaseResult(updated);
    }
    const db = getMockDb();
    const idx = db.nutritionPlans.findIndex((p) => p.id === id);
    if (idx < 0) throw new Error('Nutrition plan not found.');
    db.nutritionPlans[idx] = {
      ...db.nutritionPlans[idx],
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    saveMockDb(db);
    return simulateLatency(mockResult(db.nutritionPlans[idx]));
  },

  async assignToTrainees(planId: string, traineeIds: string[]): Promise<ApiResult<NutritionPlan>> {
    if (!IS_MOCK_DATA_MODE) {
      const updated = await firebaseNutritionPlanService.assignToTrainees(planId, traineeIds);
      return firebaseResult(updated);
    }
    const db = getMockDb();
    const idx = db.nutritionPlans.findIndex((p) => p.id === planId);
    if (idx < 0) throw new Error('Nutrition plan not found.');
    const prevAssigned = new Set(db.nutritionPlans[idx].assignedTraineeIds);
    const matchedIds = new Set<string>();
    const canonicalIds: string[] = [];
    for (const rawId of traineeIds.filter(Boolean)) {
      const trainee = db.trainees.find(
        (t) => t.id === rawId || t.uid === rawId || t.userId === rawId
      );
      const canonical = trainee?.id || trainee?.uid || rawId;
      if (!matchedIds.has(canonical)) {
        matchedIds.add(canonical);
        canonicalIds.push(canonical);
      }
    }
    db.nutritionPlans[idx].assignedTraineeIds = canonicalIds;
    db.trainees = db.trainees.map((t) => {
      const isAssigned = [t.id, t.uid, t.userId].some(
        (candidate) => Boolean(candidate && matchedIds.has(candidate))
      );
      if (isAssigned) {
        return { ...t, currentNutritionPlanId: planId };
      }
      if (t.currentNutritionPlanId === planId && !isAssigned) {
        return { ...t, currentNutritionPlanId: undefined };
      }
      return t;
    });
    const now = new Date().toISOString();
    for (const tid of canonicalIds) {
      if (!prevAssigned.has(tid)) {
        db.notifications.unshift({
          id: generateId('notif'),
          userId: tid,
          title: 'Nutrition plan assigned',
          message: `You were assigned "${db.nutritionPlans[idx].name}".`,
          type: 'info',
          isRead: false,
          createdAt: now,
          link: '/trainee/nutrition',
        });
      }
    }
    saveMockDb(db);
    return simulateLatency(mockResult(db.nutritionPlans[idx]));
  },

  async setApprovalStatus(
    planId: string,
    approvalStatus: ApprovalStatus,
    approvedByProfessional: string,
    professionalCredentials?: string
  ): Promise<ApiResult<NutritionPlan>> {
    if (!IS_MOCK_DATA_MODE) {
      const updated = await firebaseNutritionPlanService.setApprovalStatus(
        planId,
        approvalStatus,
        professionalCredentials
      );
      return firebaseResult(updated);
    }
    const db = getMockDb();
    const idx = db.nutritionPlans.findIndex((p) => p.id === planId);
    if (idx < 0) throw new Error('Nutrition plan not found.');
    const existing = db.nutritionPlans[idx];
    const now = new Date().toISOString();
    const canonicalAssigned = Array.from(
      new Set(
        (existing.assignedTraineeIds ?? []).filter(Boolean).map((rawId) => {
          const trainee = db.trainees.find(
            (t) => t.id === rawId || t.uid === rawId || t.userId === rawId
          );
          return trainee?.id || trainee?.uid || rawId;
        })
      )
    );
    db.nutritionPlans[idx] = {
      ...existing,
      approvalStatus,
      approvedByProfessional:
        approvalStatus === 'approved'
          ? existing.approvedByProfessional || approvedByProfessional
          : existing.approvedByProfessional,
      professionalCredentials:
        approvalStatus === 'approved'
          ? existing.professionalCredentials || professionalCredentials
          : existing.professionalCredentials,
      approvedAt: approvalStatus === 'approved' ? now : undefined,
      assignedTraineeIds:
        approvalStatus === 'approved' ? canonicalAssigned : existing.assignedTraineeIds,
      updatedAt: now,
    };
    if (approvalStatus === 'approved') {
      const assignedSet = new Set(canonicalAssigned);
      db.trainees = db.trainees.map((t) =>
        [t.id, t.uid, t.userId].some((id) => Boolean(id && assignedSet.has(id)))
          ? { ...t, currentNutritionPlanId: planId }
          : t
      );
      for (const tid of canonicalAssigned) {
        db.notifications.unshift({
          id: generateId('notif'),
          userId: tid,
          title: 'Nutrition plan approved',
          message: `"${existing.name}" has been approved and is ready to view.`,
          type: 'success',
          isRead: false,
          createdAt: now,
          link: '/trainee/nutrition',
        });
      }
    }
    saveMockDb(db);
    return simulateLatency(mockResult(db.nutritionPlans[idx]));
  },
};

// ---------------------------------------------------------------------------
// Workout Schedules
// ---------------------------------------------------------------------------

export type CreateScheduleInput = Omit<WorkoutSchedule, 'id'>;

function getMockCaller(): { id?: string; role?: UserRole } {
  const raw = getStoredSessionRaw();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as { user?: { id?: string; role?: UserRole } };
    return { id: parsed.user?.id, role: parsed.user?.role };
  } catch {
    return {};
  }
}

function getMockCallerRole(): UserRole | undefined {
  return getMockCaller().role;
}

export const scheduleService = {
  async list(): Promise<ApiResult<WorkoutSchedule[]>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const list = await firebaseScheduleService.list(caller.role, caller.uid);
      return firebaseResult(list);
    }
    const db = getMockDb();
    return simulateLatency(mockResult(db.schedules));
  },

  subscribe(
    onData: (schedules: WorkoutSchedule[]) => void,
    onError?: (err: Error) => void
  ): () => void {
    if (!IS_MOCK_DATA_MODE) {
      let cancelled = false;
      let unsubscribeFn: (() => void) | null = null;
      getFirebaseCaller()
        .then((caller) => {
          if (cancelled) return;
          unsubscribeFn = firebaseScheduleService.subscribe(
            caller.role,
            caller.uid,
            onData,
            onError
          );
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            onError?.(err instanceof Error ? err : new Error('Failed to sync workout schedules.'));
          }
        });
      return () => {
        cancelled = true;
        unsubscribeFn?.();
      };
    }

    return subscribeMockDb(() => {
      onData(getMockDb().schedules);
    });
  },

  async create(input: CreateScheduleInput): Promise<ApiResult<WorkoutSchedule>> {
    const slot = validateScheduleSlot({
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
    });
    if (!slot.valid) {
      throw new Error(slot.error || 'Invalid workout schedule time slot.');
    }

    if (input.status !== 'scheduled') {
      throw new Error(
        'A newly scheduled future session must start with status Scheduled. Attendance status is derived from trainee actions and schedule time.'
      );
    }

    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const created = await firebaseScheduleService.create(
        {
          ...input,
          startAtMs: slot.startAtMs,
          endAtMs: slot.endAtMs,
          timeZone: slot.timeZone,
        },
        caller.uid
      );
      return firebaseResult(created);
    }

    const db = getMockDb();
    const trainee = db.trainees.find(
      (t) => t.id === input.traineeId || t.uid === input.traineeId || t.userId === input.traineeId
    );
    const canonicalTraineeId = trainee?.id || trainee?.uid || input.traineeId;
    const normalizedTraineeEmail =
      normalizeTraineeEmail(trainee?.email) || normalizeTraineeEmail(input.traineeEmail);
    const now = new Date().toISOString();
    const created: WorkoutSchedule = {
      ...input,
      id: generateId('sch'),
      traineeId: canonicalTraineeId,
      ...(normalizedTraineeEmail ? { traineeEmail: normalizedTraineeEmail } : {}),
      traineeName: trainee?.name ?? input.traineeName,
      startAtMs: slot.startAtMs,
      endAtMs: slot.endAtMs,
      timeZone: slot.timeZone,
      statusUpdatedAt: now,
      createdAt: now,
      updatedAt: now,
    };
    db.schedules.unshift(created);
    db.notifications.unshift({
      id: generateId('notif'),
      userId: canonicalTraineeId,
      title: 'New workout scheduled',
      message: `${created.trainerName} scheduled "${created.sessionTitle}" on ${created.date} (${formatTimeRange12Hour(created.startTime, created.endTime)}).`,
      type: 'info',
      isRead: false,
      createdAt: now,
      link: '/schedule',
    });
    db.auditLogs.unshift({
      id: generateId('audit'),
      action: 'SCHEDULE_CREATED',
      actorUid: input.trainerId,
      actorRole: 'trainer',
      targetCollection: 'workoutSchedules',
      targetId: created.id,
      summary: `Scheduled "${created.sessionTitle}" on ${created.date} (${formatTimeRange12Hour(created.startTime, created.endTime)}).`,
      createdAt: now,
    });
    saveMockDb(db);
    return simulateLatency(mockResult(created));
  },

  async update(id: string, updates: Partial<WorkoutSchedule>): Promise<ApiResult<WorkoutSchedule>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const updated = await firebaseScheduleService.update(id, updates, caller.uid);
      return firebaseResult(updated);
    }
    const db = getMockDb();
    const idx = db.schedules.findIndex((s) => s.id === id);
    if (idx < 0) throw new Error('Workout session not found.');
    const existing = db.schedules[idx];
    const timingChanged =
      (updates.date !== undefined && updates.date !== existing.date) ||
      (updates.startTime !== undefined && updates.startTime !== existing.startTime) ||
      (updates.endTime !== undefined && updates.endTime !== existing.endTime);

    let timingPatch: Partial<WorkoutSchedule> = {};
    if (timingChanged) {
      const slot = validateScheduleSlot({
        date: updates.date ?? existing.date,
        startTime: updates.startTime ?? existing.startTime,
        endTime: updates.endTime ?? existing.endTime,
      });
      if (!slot.valid) {
        throw new Error(slot.error || 'Invalid workout schedule time slot.');
      }
      timingPatch = {
        startAtMs: slot.startAtMs,
        endAtMs: slot.endAtMs,
        timeZone: slot.timeZone,
      };
    }

    const mockRole = getMockCallerRole();
    const now = new Date().toISOString();
    const statusChanged = updates.status !== undefined && updates.status !== existing.status;
    const reasonChanged =
      updates.statusTransitionReason !== undefined &&
      updates.statusTransitionReason !== existing.statusTransitionReason;
    const attendanceTimestampChanged =
      (updates.startedAt !== undefined && updates.startedAt !== existing.startedAt) ||
      (updates.completedAt !== undefined && updates.completedAt !== existing.completedAt) ||
      (updates.excusedAt !== undefined && updates.excusedAt !== existing.excusedAt) ||
      (updates.missedAt !== undefined && updates.missedAt !== existing.missedAt);

    if (mockRole === 'trainer' && (statusChanged || reasonChanged || attendanceTimestampChanged)) {
      throw new Error(
        'Trainers cannot manually change session status. Status is derived automatically from trainee actions and scheduled end time.'
      );
    }

    if (statusChanged && updates.status) {
      const transition = validateStatusTransition(
        {
          date: updates.date ?? existing.date,
          startTime: updates.startTime ?? existing.startTime,
          endTime: updates.endTime ?? existing.endTime,
          startAtMs: timingPatch.startAtMs ?? existing.startAtMs,
          endAtMs: timingPatch.endAtMs ?? existing.endAtMs,
        },
        updates.status,
        Date.now()
      );
      if (!transition.valid) {
        throw new Error(transition.error || 'This status update is not allowed at this time.');
      }
    }
    const recordStatusAudit = mockRole !== 'trainer' && (statusChanged || reasonChanged);
    const nextStatus = updates.status ?? existing.status;
    const safeUpdates: Partial<WorkoutSchedule> =
      mockRole === 'trainer' ? { ...updates } : updates;
    if (mockRole === 'trainer') {
      delete safeUpdates.status;
      delete safeUpdates.startedAt;
      delete safeUpdates.completedAt;
      delete safeUpdates.excusedAt;
      delete safeUpdates.missedAt;
      delete safeUpdates.statusUpdatedAt;
      delete safeUpdates.statusUpdatedBy;
      delete safeUpdates.statusTransitionReason;
    }
    db.schedules[idx] = {
      ...existing,
      ...safeUpdates,
      ...timingPatch,
      updatedAt: now,
      ...(recordStatusAudit
        ? {
            statusUpdatedAt: now,
            ...(statusChanged && nextStatus === 'completed' ? { completedAt: now } : {}),
            ...(statusChanged && nextStatus === 'excused' ? { excusedAt: now } : {}),
            ...(statusChanged && nextStatus === 'missed' ? { missedAt: now } : {}),
          }
        : {}),
    };
    if (recordStatusAudit) {
      db.auditLogs.unshift({
        id: generateId('audit'),
        action: 'SCHEDULE_STATUS_UPDATED',
        actorUid: existing.trainerId,
        actorRole: mockRole ?? 'admin',
        targetCollection: 'workoutSchedules',
        targetId: id,
        summary: `Updated session "${existing.sessionTitle}" from ${existing.status} to ${nextStatus}${updates.statusTransitionReason ? ` (${updates.statusTransitionReason})` : ''}.`,
        createdAt: now,
      });
    }
    saveMockDb(db);
    return simulateLatency(mockResult(db.schedules[idx]));
  },

  async updateStatus(
    id: string,
    status: SessionStatus,
    reason?: string
  ): Promise<ApiResult<WorkoutSchedule>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      if (caller.role === 'trainer') {
        throw new Error(
          'Trainers cannot manually change session status. Status is derived automatically from trainee actions and scheduled end time.'
        );
      }
    } else if (getMockCallerRole() === 'trainer') {
      throw new Error(
        'Trainers cannot manually change session status. Status is derived automatically from trainee actions and scheduled end time.'
      );
    }
    return this.update(id, {
      status,
      ...(reason?.trim() ? { statusTransitionReason: reason.trim() } : {}),
    });
  },

  async startWorkout(
    id: string,
    logs: WorkoutLog[] = [],
    allSchedules?: WorkoutSchedule[]
  ): Promise<ApiResult<WorkoutSchedule>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const updated = await firebaseScheduleService.startWorkout(
        id,
        logs,
        allSchedules,
        caller.uid
      );
      return firebaseResult(updated);
    }

    const db = getMockDb();
    const idx = db.schedules.findIndex((s) => s.id === id);
    if (idx < 0) throw new Error('Workout session not found.');
    const existing = db.schedules[idx];
    const check = validateTraineeWorkoutStart(
      existing,
      logs.length > 0 ? logs : db.workoutLogs,
      Date.now(),
      allSchedules ?? db.schedules
    );
    if (!check.valid) {
      throw new Error(check.error || 'This workout cannot be started right now.');
    }

    const now = new Date().toISOString();
    const updated: WorkoutSchedule = {
      ...existing,
      status: 'in_progress',
      startedAt: now,
      statusUpdatedAt: now,
      statusUpdatedBy: existing.traineeId,
      statusTransitionReason: 'Workout started by trainee',
      updatedAt: now,
      updatedBy: existing.traineeId,
    };
    db.schedules[idx] = updated;
    db.auditLogs.unshift({
      id: generateId('audit'),
      action: 'SCHEDULE_WORKOUT_STARTED',
      actorUid: existing.traineeId,
      actorRole: 'trainee',
      targetCollection: 'workoutSchedules',
      targetId: id,
      summary: `${existing.traineeName} started "${existing.sessionTitle}" (${existing.date}).`,
      metadata: {
        traineeId: existing.traineeId,
        trainerId: existing.trainerId,
        startedAt: now,
      },
      createdAt: now,
    });
    db.notifications.unshift({
      id: generateId('notif'),
      userId: existing.trainerId,
      title: 'Workout started',
      message: `${existing.traineeName} started "${existing.sessionTitle}".`,
      type: 'info',
      isRead: false,
      createdAt: now,
      link: '/schedule',
    });
    db.activityFeed.unshift({
      id: generateId('act'),
      actorName: existing.traineeName,
      actorRole: 'trainee',
      action: 'started workout',
      target: existing.sessionTitle,
      timestamp: now,
      category: 'workout',
    });
    saveMockDb(db);
    return simulateLatency(mockResult(updated));
  },

  async completeWorkout(
    id: string,
    logs: WorkoutLog[] = [],
    allSchedules?: WorkoutSchedule[]
  ): Promise<ApiResult<WorkoutSchedule>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const updated = await firebaseScheduleService.completeWorkout(
        id,
        logs,
        allSchedules,
        caller.uid
      );
      return firebaseResult(updated);
    }

    const db = getMockDb();
    const idx = db.schedules.findIndex((s) => s.id === id);
    if (idx < 0) throw new Error('Workout session not found.');
    const existing = db.schedules[idx];
    const check = validateTraineeWorkoutComplete(
      existing,
      logs.length > 0 ? logs : db.workoutLogs,
      Date.now(),
      allSchedules ?? db.schedules
    );
    if (!check.valid) {
      throw new Error(check.error || 'This workout cannot be completed right now.');
    }

    const now = new Date().toISOString();
    const updated: WorkoutSchedule = {
      ...existing,
      status: 'completed',
      completedAt: now,
      statusUpdatedAt: now,
      statusUpdatedBy: existing.traineeId,
      statusTransitionReason: 'Workout completed by trainee',
      updatedAt: now,
      updatedBy: existing.traineeId,
    };
    db.schedules[idx] = updated;
    db.auditLogs.unshift({
      id: generateId('audit'),
      action: 'SCHEDULE_WORKOUT_COMPLETED',
      actorUid: existing.traineeId,
      actorRole: 'trainee',
      targetCollection: 'workoutSchedules',
      targetId: id,
      summary: `${existing.traineeName} completed "${existing.sessionTitle}" (${existing.date}).`,
      metadata: {
        traineeId: existing.traineeId,
        trainerId: existing.trainerId,
        completedAt: now,
      },
      createdAt: now,
    });
    db.notifications.unshift({
      id: generateId('notif'),
      userId: existing.trainerId,
      title: 'Workout completed',
      message: `${existing.traineeName} completed "${existing.sessionTitle}".`,
      type: 'success',
      isRead: false,
      createdAt: now,
      link: '/schedule',
    });
    db.activityFeed.unshift({
      id: generateId('act'),
      actorName: existing.traineeName,
      actorRole: 'trainee',
      action: 'completed workout',
      target: existing.sessionTitle,
      timestamp: now,
      category: 'workout',
    });
    saveMockDb(db);
    return simulateLatency(mockResult(updated));
  },

  async submitExcuse(
    id: string,
    reason: string,
    logs: WorkoutLog[] = [],
    allSchedules?: WorkoutSchedule[]
  ): Promise<ApiResult<WorkoutSchedule>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const updated = await firebaseScheduleService.submitExcuse(
        id,
        reason,
        logs,
        allSchedules,
        caller.uid
      );
      return firebaseResult(updated);
    }

    const mockRole = getMockCallerRole();
    if (mockRole && mockRole !== 'trainee') {
      throw new Error('Only the assigned trainee can submit an excuse request.');
    }

    const db = getMockDb();
    const idx = db.schedules.findIndex((s) => s.id === id);
    if (idx < 0) throw new Error('Workout session not found.');
    const existing = db.schedules[idx];
    const check = validateTraineeExcuseRequest(
      existing,
      logs.length > 0 ? logs : db.workoutLogs,
      Date.now(),
      allSchedules ?? db.schedules,
      reason
    );
    if (!check.valid) {
      throw new Error(check.error || 'Cannot submit an excuse for this session.');
    }

    const trimmedReason = reason.trim();
    const now = new Date().toISOString();
    const updated: WorkoutSchedule = {
      ...existing,
      status: 'excused',
      excusedAt: now,
      statusUpdatedAt: now,
      statusUpdatedBy: existing.traineeId,
      statusTransitionReason: trimmedReason,
      updatedAt: now,
      updatedBy: existing.traineeId,
    };
    db.schedules[idx] = updated;
    db.auditLogs.unshift({
      id: generateId('audit'),
      action: 'SCHEDULE_EXCUSE_SUBMITTED',
      actorUid: existing.traineeId,
      actorRole: 'trainee',
      targetCollection: 'workoutSchedules',
      targetId: id,
      summary: `${existing.traineeName} submitted an excuse for "${existing.sessionTitle}" (${existing.date}): ${trimmedReason}`,
      metadata: {
        traineeId: existing.traineeId,
        trainerId: existing.trainerId,
        excusedAt: now,
      },
      createdAt: now,
    });
    db.notifications.unshift({
      id: generateId('notif'),
      userId: existing.trainerId,
      title: 'Excuse submitted',
      message: `${existing.traineeName} excused "${existing.sessionTitle}": ${trimmedReason}`,
      type: 'warning',
      isRead: false,
      createdAt: now,
      link: '/schedule',
    });
    db.activityFeed.unshift({
      id: generateId('act'),
      actorName: existing.traineeName,
      actorRole: 'trainee',
      action: 'submitted an excuse for',
      target: existing.sessionTitle,
      timestamp: now,
      category: 'workout',
    });
    saveMockDb(db);
    return simulateLatency(mockResult(updated));
  },

  async syncExpiredSchedules(
    schedules: WorkoutSchedule[],
    logs: WorkoutLog[]
  ): Promise<WorkoutSchedule[]> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      return firebaseScheduleService.syncExpiredSchedules(
        schedules,
        logs,
        caller.uid,
        caller.role
      );
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const db = getMockDb();
    let changed = false;

    const next = schedules.map((s) => {
      if (!resolveEffectiveScheduleStatus(s, logs, nowMs, schedules).needsAutoMissPersistence) {
        return s;
      }
      changed = true;
      const reason = 'Automated transition: scheduled end time passed without completion or excuse.';
      const updated: WorkoutSchedule = {
        ...s,
        status: 'missed',
        missedAt: nowIso,
        statusUpdatedAt: nowIso,
        statusTransitionReason: reason,
        updatedAt: nowIso,
      };
      const dbIdx = db.schedules.findIndex((item) => item.id === s.id);
      if (dbIdx >= 0) db.schedules[dbIdx] = updated;
      db.auditLogs.unshift({
        id: generateId('audit'),
        action: 'SCHEDULE_AUTO_MISSED',
        actorUid: s.trainerId,
        actorRole: 'trainer',
        targetCollection: 'workoutSchedules',
        targetId: s.id,
        summary: `Auto-marked "${s.sessionTitle}" (${s.date}) as missed.`,
        createdAt: nowIso,
      });
      return updated;
    });

    if (changed) saveMockDb(db);
    return next;
  },
};

// ---------------------------------------------------------------------------
// Workout Logs & Meal Logs
// ---------------------------------------------------------------------------

export type CreateWorkoutLogInput = Omit<WorkoutLog, 'id' | 'updatedAt'>;

export const workoutLogService = {
  async list(): Promise<ApiResult<WorkoutLog[]>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const list = await firebaseWorkoutLogService.list(caller.role, caller.uid);
      return firebaseResult(list);
    }
    const db = getMockDb();
    return simulateLatency(mockResult(db.workoutLogs));
  },

  subscribe(
    onData: (logs: WorkoutLog[]) => void,
    onError?: (err: Error) => void
  ): () => void {
    if (!IS_MOCK_DATA_MODE) {
      let cancelled = false;
      let unsubscribeFn: (() => void) | null = null;
      getFirebaseCaller()
        .then((caller) => {
          if (cancelled) return;
          unsubscribeFn = firebaseWorkoutLogService.subscribe(
            caller.role,
            caller.uid,
            onData,
            onError
          );
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            onError?.(err instanceof Error ? err : new Error('Failed to sync workout logs.'));
          }
        });
      return () => {
        cancelled = true;
        unsubscribeFn?.();
      };
    }

    return subscribeMockDb(() => {
      onData(getMockDb().workoutLogs);
    });
  },

  async create(input: CreateWorkoutLogInput): Promise<ApiResult<WorkoutLog>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const created = await firebaseWorkoutLogService.create(input, caller.uid);
      return firebaseResult(created);
    }
    const db = getMockDb();
    const created: WorkoutLog = {
      ...input,
      id: generateId('log'),
      updatedAt: new Date().toISOString(),
    };
    db.workoutLogs.unshift(created);
    db.activityFeed.unshift({
      id: generateId('act'),
      actorName: created.traineeName,
      actorRole: 'trainee',
      action: `logged workout (${created.status})`,
      target: created.workoutPlanName,
      timestamp: created.updatedAt,
      category: 'workout',
    });
    saveMockDb(db);
    return simulateLatency(mockResult(created));
  },

  async update(id: string, updates: Partial<WorkoutLog>): Promise<ApiResult<WorkoutLog>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const updated = await firebaseWorkoutLogService.update(id, updates, caller.uid);
      return firebaseResult(updated);
    }
    const db = getMockDb();
    const idx = db.workoutLogs.findIndex((l) => l.id === id);
    if (idx < 0) throw new Error('Workout log not found.');
    db.workoutLogs[idx] = {
      ...db.workoutLogs[idx],
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    saveMockDb(db);
    return simulateLatency(mockResult(db.workoutLogs[idx]));
  },
};

export const mealLogService = {
  async list(traineeId?: string): Promise<ApiResult<MealLog[]>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const effectiveId = caller.role === 'trainee' ? caller.uid : traineeId;
      let allowedTraineeIds: string[] | undefined;
      if (!effectiveId && caller.role === 'trainer') {
        const assigned = await firebaseTraineeService.list('trainer', caller.uid);
        allowedTraineeIds = assigned.map((t) => t.id);
      }
      const list = await firebaseMealLogService.list(effectiveId, allowedTraineeIds);
      return firebaseResult(list);
    }
    const db = getMockDb();
    const list = traineeId ? db.mealLogs.filter((m) => m.traineeId === traineeId) : db.mealLogs;
    const sorted = [...list].sort((a, b) => b.mealDate.localeCompare(a.mealDate));
    return simulateLatency(mockResult(sorted));
  },

  subscribe(
    onData: (logs: MealLog[]) => void,
    onError?: (err: Error) => void
  ): () => void {
    if (!IS_MOCK_DATA_MODE) {
      let cancelled = false;
      let unsubscribeFn: (() => void) | null = null;
      getFirebaseCaller()
        .then(async (caller) => {
          if (cancelled) return;
          let allowedTraineeIds: string[] | undefined;
          if (caller.role === 'trainer') {
            const assigned = await firebaseTraineeService.list('trainer', caller.uid);
            allowedTraineeIds = assigned.map((t) => t.id);
          }
          if (cancelled) return;
          unsubscribeFn = firebaseMealLogService.subscribe(
            caller.role,
            caller.uid,
            onData,
            onError,
            allowedTraineeIds
          );
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            onError?.(err instanceof Error ? err : new Error('Failed to sync meal logs.'));
          }
        });
      return () => {
        cancelled = true;
        unsubscribeFn?.();
      };
    }

    return subscribeMockDb(() => {
      const sorted = [...getMockDb().mealLogs].sort((a, b) => b.mealDate.localeCompare(a.mealDate));
      onData(sorted);
    });
  },

  async create(
    input: Omit<MealLog, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<ApiResult<MealLog>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const created = await firebaseMealLogService.create(input, caller.uid);
      return firebaseResult(created);
    }
    const db = getMockDb();
    const matchedTrainee = db.trainees.find(
      (t) => t.id === input.traineeId || t.uid === input.traineeId || t.userId === input.traineeId
    );
    const canonicalTraineeId = matchedTrainee?.id || matchedTrainee?.uid || input.traineeId;
    const now = new Date().toISOString();
    const created: MealLog = {
      ...input,
      id: generateId('mlog'),
      traineeId: canonicalTraineeId,
      traineeName: matchedTrainee?.name ?? input.traineeName,
      createdAt: now,
      updatedAt: now,
    };
    db.mealLogs.unshift(created);
    if (matchedTrainee?.assignedTrainerId) {
      db.notifications.unshift({
        id: generateId('notif'),
        userId: matchedTrainee.assignedTrainerId,
        title: 'Meal log submitted',
        message: `${created.traineeName} logged ${created.mealTitle} (${created.completed ? 'completed' : 'missed'}).`,
        type: created.completed ? 'info' : 'warning',
        isRead: false,
        createdAt: now,
        link: '/trainer/nutrition-plans?tab=logs',
      });
    }
    saveMockDb(db);
    return simulateLatency(mockResult(created));
  },
};

// ---------------------------------------------------------------------------
// Body Measurements
// ---------------------------------------------------------------------------

export type CreateMeasurementInput = Omit<BodyMeasurement, 'id' | 'bmi'>;

export const measurementService = {
  async list(traineeId?: string): Promise<ApiResult<BodyMeasurement[]>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const effectiveTraineeId = caller.role === 'trainee' ? caller.uid : traineeId;
      let allowedTraineeIds: string[] | undefined;
      if (!effectiveTraineeId && caller.role === 'trainer') {
        const assigned = await firebaseTraineeService.list('trainer', caller.uid);
        allowedTraineeIds = assigned.map((t) => t.id);
      }
      const list = await firebaseMeasurementService.list(effectiveTraineeId, allowedTraineeIds);
      return firebaseResult(list);
    }
    const db = getMockDb();
    const list = traineeId
      ? db.measurements.filter((m) => m.traineeId === traineeId)
      : db.measurements;
    const sorted = [...list].sort((a, b) => b.measurementDate.localeCompare(a.measurementDate));
    return simulateLatency(mockResult(sorted));
  },

  async create(input: CreateMeasurementInput): Promise<ApiResult<BodyMeasurement>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const created = await firebaseMeasurementService.create(input, caller.uid);
      return firebaseResult(created);
    }
    const db = getMockDb();
    const bmi = calculateBmi(input.weightKg, input.heightCm);
    const created: BodyMeasurement = {
      ...input,
      id: generateId('meas'),
      bmi,
    };
    db.measurements.unshift(created);
    const tIdx = db.trainees.findIndex((t) => t.id === input.traineeId);
    if (tIdx >= 0) {
      db.trainees[tIdx].currentWeightKg = input.weightKg;
      db.trainees[tIdx].heightCm = input.heightCm;
    }
    db.activityFeed.unshift({
      id: generateId('act'),
      actorName: input.traineeName,
      actorRole: 'trainee',
      action: 'recorded measurement',
      target: `${input.weightKg} kg • BMI ${bmi}`,
      timestamp: new Date().toISOString(),
      category: 'measurement',
    });
    saveMockDb(db);
    return simulateLatency(mockResult(created));
  },

  async update(id: string, updates: Partial<BodyMeasurement>): Promise<ApiResult<BodyMeasurement>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const updated = await firebaseMeasurementService.update(id, updates, caller.uid);
      return firebaseResult(updated);
    }
    const db = getMockDb();
    const idx = db.measurements.findIndex((m) => m.id === id);
    if (idx < 0) throw new Error('Measurement record not found.');
    const merged = { ...db.measurements[idx], ...updates };
    merged.bmi = calculateBmi(merged.weightKg, merged.heightCm);
    db.measurements[idx] = merged;
    saveMockDb(db);
    return simulateLatency(mockResult(merged));
  },
};

// ---------------------------------------------------------------------------
// Feedback & Follow-up
// ---------------------------------------------------------------------------

export type CreateFeedbackInput = Omit<
  ProgressFeedback,
  'id' | 'submittedAt' | 'followUpHistory'
>;

export const feedbackService = {
  async list(): Promise<ApiResult<ProgressFeedback[]>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const list = await firebaseFeedbackService.list(caller.role, caller.uid);
      return firebaseResult(list);
    }
    const db = getMockDb();
    const sorted = [...db.feedback].sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
    return simulateLatency(mockResult(sorted));
  },

  async create(
    input: CreateFeedbackInput,
    authorName: string,
    authorRole: UserRole
  ): Promise<ApiResult<ProgressFeedback>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const created = await firebaseFeedbackService.create(
        input,
        authorName,
        authorRole,
        caller.uid
      );
      return firebaseResult(created);
    }
    const db = getMockDb();
    const now = new Date().toISOString();
    const id = generateId('fb');
    const created: ProgressFeedback = {
      ...input,
      id,
      submittedAt: now,
      followUpHistory: [
        {
          id: generateId('fu'),
          feedbackId: id,
          actionTaken: 'Initial feedback and follow-up record created.',
          performedBy: authorName,
          performedByRole: authorRole,
          recordedAt: now,
          nextFollowUpDate: input.followUpDate,
        },
      ],
    };
    db.feedback.unshift(created);
    saveMockDb(db);
    return simulateLatency(mockResult(created));
  },

  async addFollowUpAction(
    feedbackId: string,
    action: {
      trainerComments?: string;
      reviewStatus: ReviewStatus;
      followUpDate?: string;
      notes?: string;
      actionTaken: string;
      performedBy: string;
      performedByRole: UserRole;
    }
  ): Promise<ApiResult<ProgressFeedback>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const updated = await firebaseFeedbackService.addFollowUpAction(
        feedbackId,
        action,
        caller.uid
      );
      return firebaseResult(updated);
    }
    const db = getMockDb();
    const idx = db.feedback.findIndex((f) => f.id === feedbackId);
    if (idx < 0) throw new Error('Feedback record not found.');
    const existing = db.feedback[idx];
    const record: FollowUpRecord = {
      id: generateId('fu'),
      feedbackId,
      actionTaken: action.actionTaken,
      performedBy: action.performedBy,
      performedByRole: action.performedByRole,
      recordedAt: new Date().toISOString(),
      nextFollowUpDate: action.followUpDate,
    };

    db.feedback[idx] = {
      ...existing,
      trainerComments: action.trainerComments ?? existing.trainerComments,
      reviewStatus: action.reviewStatus,
      followUpDate: action.followUpDate ?? existing.followUpDate,
      notes: action.notes ?? existing.notes,
      followUpHistory: [...existing.followUpHistory, record],
    };
    saveMockDb(db);
    return simulateLatency(mockResult(db.feedback[idx]));
  },
};

// ---------------------------------------------------------------------------
// Notifications, Audit Logs & Analytics
// ---------------------------------------------------------------------------

function filterMockNotifications(items: Notification[], callerId?: string): Notification[] {
  if (!callerId) return [];
  return items.filter((n) => n.userId === callerId || n.userId === 'all');
}

export const notificationService = {
  async list(): Promise<ApiResult<Notification[]>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const list = await firebaseNotificationService.list(caller.uid);
      return firebaseResult(list);
    }
    const db = getMockDb();
    const { id: callerId } = getMockCaller();
    return simulateLatency(
      mockResult(filterMockNotifications(db.notifications, callerId)),
      undefined
    );
  },

  subscribe(onData: (items: Notification[]) => void): () => void {
    if (!IS_MOCK_DATA_MODE) {
      return () => {};
    }
    return subscribeMockDb(() => {
      const { id: callerId } = getMockCaller();
      onData(filterMockNotifications(getMockDb().notifications, callerId));
    });
  },

  async markAllRead(): Promise<ApiResult<Notification[]>> {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      const updated = await firebaseNotificationService.markAllRead(caller.uid);
      return firebaseResult(updated);
    }
    const db = getMockDb();
    const { id: callerId } = getMockCaller();
    if (!callerId) {
      return simulateLatency(mockResult([]));
    }
    db.notifications = db.notifications.map((n) =>
      n.userId === callerId ? { ...n, isRead: true } : n
    );
    saveMockDb(db);
    return simulateLatency(
      mockResult(filterMockNotifications(db.notifications, callerId))
    );
  },
};

export const auditLogService = {
  async list(limitCount = 50): Promise<ApiResult<AuditLog[]>> {
    if (!IS_MOCK_DATA_MODE) {
      const list = await firebaseAuditService.list(limitCount);
      return firebaseResult(list);
    }
    const db = getMockDb();
    const sorted = [...db.auditLogs].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return simulateLatency(mockResult(sorted.slice(0, limitCount)));
  },
};

export const userAdminService = {
  async listUsers(): Promise<ApiResult<User[]>> {
    if (!IS_MOCK_DATA_MODE) {
      const list = await firebaseUserAdminService.listUsers(100);
      return firebaseResult(list);
    }
    const db = getMockDb();
    return simulateLatency(mockResult([db.admin, ...db.trainers, ...db.trainees]));
  },

  async provisionStaff(input: StaffProvisionPayload): Promise<ApiResult<User>> {
    if (!IS_MOCK_DATA_MODE) {
      const created = await firebaseUserAdminService.provisionStaff(input);
      return firebaseResult(created);
    }
    const db = getMockDb();
    const now = new Date().toISOString();
    const created: User = {
      id: generateId(input.role === 'admin' ? 'admin' : 'nutri'),
      name: input.name,
      email: input.email,
      phone: input.phone,
      role: input.role,
      status: 'active',
      createdAt: now,
    };
    db.auditLogs.unshift({
      id: generateId('audit'),
      action: 'USER_PROVISIONED',
      actorUid: db.admin.id,
      actorRole: 'admin',
      targetCollection: 'users',
      targetId: created.id,
      summary: `Simulated provisioning of ${input.role} account for ${input.name} (demo mode).`,
      metadata: { assignedRole: input.role },
      createdAt: now,
    });
    saveMockDb(db);
    return simulateLatency(
      mockResult(created, 'Staff account recorded in demo mode (no Firebase Auth user created).')
    );
  },
};

export const analyticsService = {
  async getDashboardOverview(): Promise<
    ApiResult<{
      activityFeed: ActivityFeedItem[];
      traineeGrowth: typeof TRAINEE_GROWTH_SERIES;
      weeklyCompletion: typeof WEEKLY_COMPLETION_SERIES;
    }>
  > {
    if (!IS_MOCK_DATA_MODE) {
      const caller = await getFirebaseCaller();
      // Admin dashboard uses operational oversight endpoints directly; avoid orphaned coaching queries.
      if (caller.role === 'admin') {
        return firebaseResult({
          activityFeed: [],
          traineeGrowth: [],
          weeklyCompletion: [],
        });
      }
      const [trainees, logs, schedules, feedback] = await Promise.all([
        caller.role === 'trainer'
          ? firebaseTraineeService.list(caller.role, caller.uid)
          : Promise.resolve([]),
        firebaseWorkoutLogService.list(caller.role, caller.uid),
        firebaseScheduleService.list(caller.role, caller.uid),
        firebaseFeedbackService.list(caller.role, caller.uid),
      ]);

      // Compute monthly trainee growth series from live Firestore trainee records
      const monthCounts = new Map<string, { total: number; active: number }>();
      for (const t of trainees) {
        const rawDate = t.startDate || t.createdAt;
        const parsed = rawDate ? parseISO(rawDate) : null;
        if (!parsed || !isValid(parsed)) continue;
        const key = format(parsed, 'yyyy-MM');
        const entry = monthCounts.get(key) ?? { total: 0, active: 0 };
        entry.total += 1;
        if (t.status === 'active') entry.active += 1;
        monthCounts.set(key, entry);
      }

      const sortedMonths = Array.from(monthCounts.keys()).sort();
      let cumulativeTotal = 0;
      let cumulativeActive = 0;
      const traineeGrowth = sortedMonths.slice(-6).map((monthKey) => {
        const counts = monthCounts.get(monthKey)!;
        cumulativeTotal += counts.total;
        cumulativeActive += counts.active;
        return {
          month: format(parseISO(`${monthKey}-01`), 'MMM'),
          totalTrainees: cumulativeTotal,
          activeTrainees: cumulativeActive,
          newRegistrations: counts.total,
        };
      });

      // Compute weekly workout completion series from live Firestore logs + expired unmatched schedules
      const nowMs = Date.now();
      const weekBuckets = new Map<
        string,
        { label: string; completed: number; missed: number; excused: number }
      >();
      const matchedScheduleIds = new Set(
        logs.map((l) => l.scheduleId).filter((sid): sid is string => Boolean(sid))
      );

      for (const log of logs) {
        const parsed = log.workoutDate ? parseISO(log.workoutDate) : null;
        if (!parsed || !isValid(parsed)) continue;
        const wkStart = startOfWeek(parsed, { weekStartsOn: 1 });
        const key = format(wkStart, 'yyyy-MM-dd');
        const bucket = weekBuckets.get(key) ?? {
          label: format(wkStart, 'MMM d'),
          completed: 0,
          missed: 0,
          excused: 0,
        };
        if (log.status === 'completed') bucket.completed += 1;
        else if (log.status === 'missed') bucket.missed += 1;
        else if (log.status === 'excused') bucket.excused += 1;
        weekBuckets.set(key, bucket);
      }

      for (const sched of schedules) {
        if (matchedScheduleIds.has(sched.id)) continue;
        const resolved = resolveEffectiveScheduleStatus(sched, logs, nowMs, schedules);
        if (resolved.matchingLog) continue;
        if (
          resolved.status !== 'completed' &&
          resolved.status !== 'missed' &&
          resolved.status !== 'excused'
        ) {
          continue;
        }
        const parsed = sched.date ? parseISO(sched.date) : null;
        if (!parsed || !isValid(parsed)) continue;
        const wkStart = startOfWeek(parsed, { weekStartsOn: 1 });
        const key = format(wkStart, 'yyyy-MM-dd');
        const bucket = weekBuckets.get(key) ?? {
          label: format(wkStart, 'MMM d'),
          completed: 0,
          missed: 0,
          excused: 0,
        };
        if (resolved.status === 'completed') bucket.completed += 1;
        else if (resolved.status === 'missed') bucket.missed += 1;
        else if (resolved.status === 'excused') bucket.excused += 1;
        weekBuckets.set(key, bucket);
      }

      const weeklyCompletion = Array.from(weekBuckets.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-6)
        .map(([, val]) => ({
          week: val.label,
          completed: val.completed,
          missed: val.missed,
          excused: val.excused,
        }));

      const activityFeed: ActivityFeedItem[] = [
        ...logs.slice(0, 4).map((l) => ({
          id: `log-${l.id}`,
          actorName: l.traineeName,
          actorRole: 'trainee' as UserRole,
          action: `logged workout (${l.status})`,
          target: l.workoutPlanName,
          timestamp: l.updatedAt,
          category: 'workout' as const,
        })),
        ...feedback.slice(0, 4).map((f) => ({
          id: `fb-${f.id}`,
          actorName: f.traineeName,
          actorRole: 'trainee' as UserRole,
          action: 'submitted feedback',
          target: f.reviewStatus.replace('_', ' '),
          timestamp: f.submittedAt,
          category: 'feedback' as const,
        })),
      ].sort((a, b) => b.timestamp.localeCompare(a.timestamp));

      return firebaseResult({
        activityFeed: activityFeed.slice(0, 8),
        traineeGrowth,
        weeklyCompletion,
      });
    }
    if (getMockCallerRole() === 'admin') {
      return simulateLatency(
        mockResult({
          activityFeed: [],
          traineeGrowth: [],
          weeklyCompletion: [],
        })
      );
    }
    const db = getMockDb();
    return simulateLatency(
      mockResult({
        activityFeed: db.activityFeed.slice(0, 8),
        traineeGrowth: TRAINEE_GROWTH_SERIES,
        weeklyCompletion: WEEKLY_COMPLETION_SERIES,
      })
    );
  },
};

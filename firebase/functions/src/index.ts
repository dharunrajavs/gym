import * as admin from 'firebase-admin';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { z } from 'zod';

if (!admin.apps.length) {
  admin.initializeApp();
}

const db = admin.firestore();
const auth = admin.auth();

export { requestRoleAiAssistant, requestStage3AiAnalysis } from './aiGateway';

function formatTime12Hour(clock: string): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(clock.trim());
  if (!match) return clock;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return clock;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

type AllowedRole = 'admin' | 'trainer' | 'trainee' | 'nutrition_professional';

function requireAuth(request: { auth?: { uid: string; token: Record<string, unknown> } }): {
  uid: string;
  role: AllowedRole | null;
} {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication is required.');
  }
  const roleVal = request.auth.token.role;
  const role =
    roleVal === 'admin' ||
    roleVal === 'trainer' ||
    roleVal === 'trainee' ||
    roleVal === 'nutrition_professional'
      ? roleVal
      : null;
  return { uid: request.auth.uid, role };
}

async function writeAuditLog(params: {
  action: string;
  actorUid: string;
  actorRole: string;
  targetCollection: string;
  targetId: string;
  summary: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  await db.collection('auditLogs').add({
    action: params.action,
    actorUid: params.actorUid,
    actorRole: params.actorRole,
    targetCollection: params.targetCollection,
    targetId: params.targetId,
    summary: params.summary,
    metadata: params.metadata ?? {},
    createdAt: new Date().toISOString(),
  });
}

async function createNotification(params: {
  userId: string;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'alert';
  link?: string;
}): Promise<void> {
  await db.collection('notifications').add({
    userId: params.userId,
    title: params.title,
    message: params.message,
    type: params.type,
    isRead: false,
    createdAt: new Date().toISOString(),
    link: params.link ?? null,
  });
}

// ---------------------------------------------------------------------------
// 1. Secure User Provisioning (Admin Only — no public admin signup)
// ---------------------------------------------------------------------------

const provisionUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
  name: z.string().min(2),
  phone: z.string().optional(),
  role: z.enum(['admin', 'trainer', 'trainee', 'nutrition_professional']),
  // Optional trainer fields
  specialization: z.string().optional(),
  certifications: z.array(z.string()).optional(),
  yearsExperience: z.number().min(0).max(60).optional(),
  maxTrainees: z.number().min(1).max(100).optional(),
  bio: z.string().optional(),
  // Optional trainee fields
  dateOfBirth: z.string().optional(),
  gender: z.enum(['male', 'female', 'other', 'prefer_not_to_say']).optional(),
  heightCm: z.number().min(100).max(250).optional(),
  initialWeightKg: z.number().min(30).max(300).optional(),
  targetWeightKg: z.number().min(30).max(300).optional(),
  fitnessGoal: z
    .enum([
      'fat_loss',
      'muscle_gain',
      'strength',
      'endurance',
      'flexibility',
      'general_fitness',
    ])
    .optional(),
  goalSummary: z.string().optional(),
  assignedTrainerId: z.string().optional(),
  assignedTrainerName: z.string().optional(),
  startDate: z.string().optional(),
});

export const provisionUser = onCall(async (request) => {
  const caller = requireAuth(request);
  if (caller.role !== 'admin') {
    throw new HttpsError('permission-denied', 'Only administrators can provision accounts.');
  }

  const parsed = provisionUserSchema.safeParse(request.data);
  if (!parsed.success) {
    throw new HttpsError('invalid-argument', parsed.error.issues[0]?.message ?? 'Invalid payload.');
  }

  const input = parsed.data;
  const now = new Date().toISOString();

  let userRecord: admin.auth.UserRecord;
  try {
    userRecord = await auth.createUser({
      email: input.email,
      password: input.password,
      displayName: input.name,
    });
  } catch (err) {
    throw new HttpsError(
      'already-exists',
      err instanceof Error ? err.message : 'Unable to create Firebase Auth user.'
    );
  }

  try {
    await auth.setCustomUserClaims(userRecord.uid, { role: input.role });

    const batch = db.batch();
    const userDocRef = db.collection('users').doc(userRecord.uid);
    batch.set(userDocRef, {
      id: userRecord.uid,
      name: input.name,
      email: input.email,
      phone: input.phone ?? '',
      role: input.role,
      status: 'active',
      createdAt: now,
      updatedAt: now,
      createdBy: caller.uid,
      updatedBy: caller.uid,
    });

    if (input.role === 'trainer') {
      batch.set(db.collection('trainerProfiles').doc(userRecord.uid), {
        id: userRecord.uid,
        name: input.name,
        email: input.email,
        phone: input.phone ?? '',
        role: 'trainer',
        status: 'active',
        specialization: input.specialization ?? 'General Conditioning',
        certifications: input.certifications ?? [],
        yearsExperience: input.yearsExperience ?? 1,
        maxTrainees: input.maxTrainees ?? 15,
        bio: input.bio ?? '',
        createdAt: now,
        updatedAt: now,
        createdBy: caller.uid,
        updatedBy: caller.uid,
      });
    } else if (input.role === 'trainee') {
      batch.set(db.collection('traineeProfiles').doc(userRecord.uid), {
        id: userRecord.uid,
        name: input.name,
        email: input.email,
        phone: input.phone ?? '',
        role: 'trainee',
        status: 'active',
        dateOfBirth: input.dateOfBirth ?? '1995-01-01',
        gender: input.gender ?? 'prefer_not_to_say',
        heightCm: input.heightCm ?? 170,
        initialWeightKg: input.initialWeightKg ?? 70,
        currentWeightKg: input.initialWeightKg ?? 70,
        targetWeightKg: input.targetWeightKg ?? null,
        fitnessGoal: input.fitnessGoal ?? 'general_fitness',
        goalSummary: input.goalSummary ?? '',
        assignedTrainerId: input.assignedTrainerId ?? '',
        assignedTrainerName: input.assignedTrainerName ?? 'Unassigned',
        startDate: input.startDate ?? now.slice(0, 10),
        createdAt: now,
        updatedAt: now,
        createdBy: caller.uid,
        updatedBy: caller.uid,
      });
    }

    await batch.commit();

    await writeAuditLog({
      action: 'USER_PROVISIONED',
      actorUid: caller.uid,
      actorRole: caller.role,
      targetCollection: 'users',
      targetId: userRecord.uid,
      summary: `Provisioned ${input.role} account.`,
      metadata: { assignedRole: input.role },
    });

    await createNotification({
      userId: userRecord.uid,
      title: 'Account Ready',
      message: 'Your PulseTrack account has been provisioned. Please review your dashboard.',
      type: 'info',
    });

    return { uid: userRecord.uid, role: input.role };
  } catch (err) {
    // Roll back Auth user creation if Firestore provisioning fails
    await auth.deleteUser(userRecord.uid).catch(() => {});
    throw new HttpsError(
      'internal',
      err instanceof Error ? err.message : 'Provisioning failed.'
    );
  }
});

// ---------------------------------------------------------------------------
// 2. Administrative Role & Status Management
// ---------------------------------------------------------------------------

const updateUserRoleSchema = z.object({
  targetUid: z.string().min(1),
  role: z.enum(['admin', 'trainer', 'trainee', 'nutrition_professional']).optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

export const updateUserAccess = onCall(async (request) => {
  const caller = requireAuth(request);
  if (caller.role !== 'admin') {
    throw new HttpsError('permission-denied', 'Only administrators can update user access.');
  }

  const parsed = updateUserRoleSchema.safeParse(request.data);
  if (!parsed.success) {
    throw new HttpsError('invalid-argument', 'Invalid targetUid, role, or status.');
  }

  const { targetUid, role, status } = parsed.data;
  if (targetUid === caller.uid && (role !== undefined || status === 'inactive')) {
    throw new HttpsError(
      'failed-precondition',
      'Administrators cannot demote or deactivate their own active session.'
    );
  }

  const now = new Date().toISOString();
  const updates: Record<string, unknown> = {
    updatedAt: now,
    updatedBy: caller.uid,
  };

  if (role) {
    await auth.setCustomUserClaims(targetUid, { role });
    updates.role = role;
  }
  if (status) {
    await auth.updateUser(targetUid, { disabled: status === 'inactive' });
    updates.status = status;
  }

  await db.collection('users').doc(targetUid).set(updates, { merge: true });

  await writeAuditLog({
    action: 'USER_ACCESS_UPDATED',
    actorUid: caller.uid,
    actorRole: caller.role,
    targetCollection: 'users',
    targetId: targetUid,
    summary: 'Updated user role or account status.',
    metadata: { role: role ?? null, status: status ?? null },
  });

  return { updated: true, targetUid };
});

// ---------------------------------------------------------------------------
// 3. Trusted Workout Plan Approval
// ---------------------------------------------------------------------------

const approveWorkoutSchema = z.object({
  planId: z.string().min(1),
  approvalStatus: z.enum(['approved', 'revision_requested']),
  notes: z.string().optional(),
});

export const approveWorkoutPlan = onCall(async (request) => {
  const caller = requireAuth(request);
  if (caller.role !== 'admin') {
    throw new HttpsError('permission-denied', 'Only administrators can approve workout plans.');
  }

  const parsed = approveWorkoutSchema.safeParse(request.data);
  if (!parsed.success) {
    throw new HttpsError('invalid-argument', 'Invalid workout plan approval payload.');
  }

  const { planId, approvalStatus, notes } = parsed.data;
  const planRef = db.collection('workoutPlans').doc(planId);
  const actorDoc = await db.collection('users').doc(caller.uid).get();
  const actorName = (actorDoc.data()?.name as string | undefined) ?? 'Administrator';
  const now = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(planRef);
    if (!snap.exists) {
      throw new HttpsError('not-found', 'Workout plan not found.');
    }
    const planData = snap.data() as {
      name: string;
      version?: number;
      createdById?: string;
      assignedTraineeIds?: string[];
    };

    const nextVersion = (planData.version ?? 1) + 1;
    tx.update(planRef, {
      approvalStatus,
      approvedBy: approvalStatus === 'approved' ? actorName : null,
      approvedAt: approvalStatus === 'approved' ? now : null,
      version: nextVersion,
      updatedAt: now,
      updatedBy: caller.uid,
      ...(notes ? { notes } : {}),
    });

    const versionRef = db.collection('workoutPlanVersions').doc();
    tx.set(versionRef, {
      id: versionRef.id,
      planId,
      version: nextVersion,
      updatedAt: now,
      updatedBy: actorName,
      changeSummary: `Approval status set to ${approvalStatus.replace('_', ' ')}`,
    });
  });

  await writeAuditLog({
    action: 'WORKOUT_PLAN_APPROVAL',
    actorUid: caller.uid,
    actorRole: caller.role,
    targetCollection: 'workoutPlans',
    targetId: planId,
    summary: `Workout plan status changed to ${approvalStatus}.`,
    metadata: { approvalStatus },
  });

  const updatedSnap = await planRef.get();
  const updated = updatedSnap.data() as { name?: string; createdById?: string } | undefined;
  if (updated?.createdById) {
    await createNotification({
      userId: updated.createdById,
      title: `Workout plan ${approvalStatus === 'approved' ? 'approved' : 'needs revision'}`,
      message: `"${updated.name ?? 'Workout Plan'}" was reviewed by ${actorName}.`,
      type: approvalStatus === 'approved' ? 'success' : 'warning',
      link: '/workout-plans',
    });
  }

  return { planId, approvalStatus };
});

// ---------------------------------------------------------------------------
// 4. Trusted Nutrition Plan Approval (Admin or Nutrition Professional)
// ---------------------------------------------------------------------------

const approveNutritionSchema = z.object({
  planId: z.string().min(1),
  approvalStatus: z.enum(['approved', 'revision_requested']),
  professionalCredentials: z.string().optional(),
});

export const approveNutritionPlan = onCall(async (request) => {
  const caller = requireAuth(request);
  if (caller.role !== 'admin' && caller.role !== 'nutrition_professional') {
    throw new HttpsError(
      'permission-denied',
      'Only administrators or nutrition professionals can approve nutrition plans.'
    );
  }

  const parsed = approveNutritionSchema.safeParse(request.data);
  if (!parsed.success) {
    throw new HttpsError('invalid-argument', 'Invalid nutrition plan approval payload.');
  }

  const { planId, approvalStatus, professionalCredentials } = parsed.data;
  const planRef = db.collection('nutritionPlans').doc(planId);
  const actorDoc = await db.collection('users').doc(caller.uid).get();
  const actorName = (actorDoc.data()?.name as string | undefined) ?? 'Authorized Reviewer';
  const now = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(planRef);
    if (!snap.exists) {
      throw new HttpsError('not-found', 'Nutrition plan not found.');
    }
    tx.update(planRef, {
      approvalStatus,
      approvedByProfessional: approvalStatus === 'approved' ? actorName : null,
      professionalCredentials:
        approvalStatus === 'approved'
          ? professionalCredentials ??
            (caller.role === 'nutrition_professional'
              ? 'Licensed Nutrition Professional'
              : 'Administrator Sign-Off')
          : null,
      approvedAt: approvalStatus === 'approved' ? now : null,
      updatedAt: now,
      updatedBy: caller.uid,
    });
  });

  await writeAuditLog({
    action: 'NUTRITION_PLAN_APPROVAL',
    actorUid: caller.uid,
    actorRole: caller.role,
    targetCollection: 'nutritionPlans',
    targetId: planId,
    summary: `Nutrition plan status changed to ${approvalStatus}.`,
    metadata: { approvalStatus },
  });

  const updatedSnap = await planRef.get();
  const updated = updatedSnap.data() as { name?: string; createdById?: string } | undefined;
  if (updated?.createdById) {
    await createNotification({
      userId: updated.createdById,
      title: `Nutrition plan ${approvalStatus === 'approved' ? 'approved' : 'needs revision'}`,
      message: `"${updated.name ?? 'Nutrition Plan'}" was reviewed by ${actorName}.`,
      type: approvalStatus === 'approved' ? 'success' : 'warning',
      link: '/nutrition-plans',
    });
  }

  return { planId, approvalStatus };
});

// ---------------------------------------------------------------------------
// 5. Privacy-Safe Notification Triggers
// ---------------------------------------------------------------------------

export const onWorkoutLogCreated = onDocumentCreated('workoutLogs/{logId}', async (event) => {
  const data = event.data?.data() as
    | { trainerId?: string; status?: string; workoutDate?: string }
    | undefined;
  if (!data?.trainerId) return;

  if (data.status === 'missed') {
    await createNotification({
      userId: data.trainerId,
      title: 'Missed workout recorded',
      message: `A scheduled workout on ${data.workoutDate ?? 'recent date'} was marked missed.`,
      type: 'alert',
      link: '/workout-logs',
    });
  }
});

export const onProgressFeedbackCreated = onDocumentCreated(
  'progressFeedback/{feedbackId}',
  async (event) => {
    const data = event.data?.data() as
      | { trainerId?: string; followUpDate?: string }
      | undefined;
    if (!data?.trainerId) return;

    await createNotification({
      userId: data.trainerId,
      title: 'New trainee feedback submitted',
      message: `A trainee check-in is ready for review (follow-up ${data.followUpDate ?? ''}).`,
      type: 'info',
      link: '/feedback',
    });
  }
);

// ---------------------------------------------------------------------------
// 6. Time-Validated Workout Scheduling (Admin or Assigned Trainer)
// ---------------------------------------------------------------------------

const scheduleSlotSchema = z.object({
  traineeId: z.string().min(1),
  traineeName: z.string().min(1),
  trainerId: z.string().min(1),
  trainerName: z.string().min(1),
  workoutPlanId: z.string().min(1),
  workoutPlanName: z.string().min(1),
  sessionTitle: z.string().min(3),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  startAtMs: z.number(),
  endAtMs: z.number(),
  timeZone: z.string().optional(),
  location: z.string().optional(),
  status: z.enum(['scheduled', 'in_progress', 'completed', 'missed', 'excused']).default('scheduled'),
  notes: z.string().optional(),
});

export const scheduleWorkoutSession = onCall(async (request) => {
  const caller = requireAuth(request);
  if (caller.role !== 'admin' && caller.role !== 'trainer') {
    throw new HttpsError(
      'permission-denied',
      'Only trainers or administrators can schedule workout sessions.'
    );
  }

  const parsed = scheduleSlotSchema.safeParse(request.data);
  if (!parsed.success) {
    throw new HttpsError('invalid-argument', parsed.error.issues[0]?.message ?? 'Invalid schedule slot.');
  }

  const input = parsed.data;
  if (input.startTime >= input.endTime || input.endAtMs <= input.startAtMs) {
    throw new HttpsError('invalid-argument', 'End time must be strictly after start time.');
  }

  if (input.startAtMs < Date.now() - 60_000) {
    throw new HttpsError(
      'failed-precondition',
      'Cannot schedule a workout in the past. Please choose a future date and time.'
    );
  }

  if (input.status !== 'scheduled') {
    throw new HttpsError(
      'failed-precondition',
      'A newly scheduled future session must start with status Scheduled.'
    );
  }

  if (caller.role === 'trainer') {
    if (input.trainerId !== caller.uid) {
      throw new HttpsError('permission-denied', 'Trainers can only schedule sessions for themselves.');
    }
    const traineeSnap = await db.collection('traineeProfiles').doc(input.traineeId).get();
    if (!traineeSnap.exists || traineeSnap.data()?.assignedTrainerId !== caller.uid) {
      throw new HttpsError(
        'permission-denied',
        'Trainers can only schedule workouts for their assigned trainees.'
      );
    }
  }

  const now = new Date().toISOString();
  const ref = db.collection('workoutSchedules').doc();
  const payload = {
    ...input,
    id: ref.id,
    statusUpdatedAt: now,
    statusUpdatedBy: caller.uid,
    createdAt: now,
    updatedAt: now,
    createdBy: caller.uid,
    updatedBy: caller.uid,
  };

  await ref.set(payload);
  await writeAuditLog({
    action: 'SCHEDULE_CREATED',
    actorUid: caller.uid,
    actorRole: caller.role,
    targetCollection: 'workoutSchedules',
    targetId: ref.id,
    summary: `Scheduled "${input.sessionTitle}" on ${input.date} (${formatTime12Hour(input.startTime)} – ${formatTime12Hour(input.endTime)}).`,
    metadata: {
      traineeId: input.traineeId,
      trainerId: input.trainerId,
      timeZone: input.timeZone ?? 'UTC',
    },
  });

  return payload;
});

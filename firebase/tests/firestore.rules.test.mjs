import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';

const PROJECT_ID = 'pulsetrack-rules-test';
const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');

let testEnv;

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: '127.0.0.1',
      port: 8080,
    },
  });
});

after(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();

    await setDoc(doc(db, 'users', 'admin-1'), {
      id: 'admin-1',
      name: 'Elena Vance',
      email: 'admin@pulsetrack.test',
      role: 'admin',
      status: 'active',
      createdAt: '2026-01-01T00:00:00Z',
    });

    await setDoc(doc(db, 'users', 'trainer-1'), {
      id: 'trainer-1',
      name: 'Marcus Sterling',
      email: 'trainer1@pulsetrack.test',
      role: 'trainer',
      status: 'active',
      createdAt: '2026-01-01T00:00:00Z',
    });

    await setDoc(doc(db, 'users', 'trainee-1'), {
      id: 'trainee-1',
      name: 'Aarav Mehta',
      email: 'trainee1@pulsetrack.test',
      role: 'trainee',
      status: 'active',
      createdAt: '2026-01-01T00:00:00Z',
    });

    await setDoc(doc(db, 'users', 'nutrition-1'), {
      id: 'nutrition-1',
      name: 'Dr. Nina Kapoor',
      email: 'rd@pulsetrack.test',
      role: 'nutrition_professional',
      status: 'active',
      createdAt: '2026-01-01T00:00:00Z',
    });

    await setDoc(doc(db, 'users', 'inactive-1'), {
      id: 'inactive-1',
      name: 'Suspended User',
      email: 'inactive@pulsetrack.test',
      role: 'trainee',
      status: 'inactive',
      createdAt: '2026-01-01T00:00:00Z',
    });

    await setDoc(doc(db, 'traineeProfiles', 'trainee-1'), {
      id: 'trainee-1',
      name: 'Aarav Mehta',
      email: 'trainee1@pulsetrack.test',
      role: 'trainee',
      status: 'active',
      assignedTrainerId: 'trainer-1',
      currentWeightKg: 80,
      heightCm: 178,
    });

    await setDoc(doc(db, 'traineeProfiles', 'trainee-4'), {
      id: 'trainee-4',
      name: 'Maya Patel',
      email: 'trainee4@pulsetrack.test',
      role: 'trainee',
      status: 'active',
      assignedTrainerId: 'trainer-2',
      currentWeightKg: 64,
      heightCm: 161,
    });

    await setDoc(doc(db, 'workoutPlans', 'wp-1'), {
      id: 'wp-1',
      name: 'Phase 1 Strength',
      createdById: 'trainer-1',
      approvalStatus: 'pending_review',
      assignedTraineeIds: ['trainee-1'],
    });

    await setDoc(doc(db, 'nutritionPlans', 'np-1'), {
      id: 'np-1',
      name: 'Balanced Cut',
      createdById: 'trainer-1',
      approvalStatus: 'pending_review',
      assignedTraineeIds: ['trainee-1'],
    });

    await setDoc(doc(db, 'workoutLogs', 'log-4'), {
      id: 'log-4',
      traineeId: 'trainee-4',
      trainerId: 'trainer-2',
      status: 'completed',
    });

    await setDoc(doc(db, 'auditLogs', 'audit-1'), {
      id: 'audit-1',
      action: 'USER_PROVISIONED',
      actorUid: 'admin-1',
      createdAt: '2026-01-01T00:00:00Z',
    });
  });
});

describe('PulseTrack Firestore Security Rules', () => {
  it('denies all unauthenticated reads and writes', async () => {
    const anonDb = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anonDb, 'users', 'trainee-1')));
    await assertFails(getDoc(doc(anonDb, 'traineeProfiles', 'trainee-1')));
    await assertFails(getDoc(doc(anonDb, 'workoutPlans', 'wp-1')));
    await assertFails(getDoc(doc(anonDb, 'auditLogs', 'audit-1')));
    await assertFails(
      setDoc(doc(anonDb, 'traineeProfiles', 'trainee-x'), { name: 'Hacker' })
    );
  });

  it('allows admin full authorized access and read-only auditLogs access', async () => {
    const adminDb = testEnv
      .authenticatedContext('admin-1', { role: 'admin' })
      .firestore();

    const snap = await assertSucceeds(getDoc(doc(adminDb, 'traineeProfiles', 'trainee-4')));
    assert.equal(snap.data().name, 'Maya Patel');

    await assertSucceeds(
      updateDoc(doc(adminDb, 'workoutPlans', 'wp-1'), {
        approvalStatus: 'approved',
        approvedBy: 'Elena Vance',
      })
    );

    await assertSucceeds(getDoc(doc(adminDb, 'auditLogs', 'audit-1')));
    // Admin cannot modify or delete existing auditLogs, nor forge another actorUid
    await assertFails(
      setDoc(doc(adminDb, 'auditLogs', 'audit-forged'), { action: 'FORGED' })
    );
    await assertFails(
      updateDoc(doc(adminDb, 'auditLogs', 'audit-1'), { action: 'TAMPERED' })
    );
    await assertFails(deleteDoc(doc(adminDb, 'auditLogs', 'audit-1')));
  });

  it('allows trainer to access assigned trainee and denies unassigned trainee', async () => {
    const trainerDb = testEnv
      .authenticatedContext('trainer-1', { role: 'trainer' })
      .firestore();

    // Assigned trainee allowed
    await assertSucceeds(getDoc(doc(trainerDb, 'traineeProfiles', 'trainee-1')));
    await assertSucceeds(
      updateDoc(doc(trainerDb, 'traineeProfiles', 'trainee-1'), {
        goalSummary: 'Updated strength milestone',
      })
    );

    // Unassigned trainee denied
    await assertFails(getDoc(doc(trainerDb, 'traineeProfiles', 'trainee-4')));
    await assertFails(getDoc(doc(trainerDb, 'workoutLogs', 'log-4')));

    // Trainer cannot reassign trainee ownership or self-approve a workout plan
    await assertFails(
      updateDoc(doc(trainerDb, 'traineeProfiles', 'trainee-1'), {
        assignedTrainerId: 'trainer-2',
      })
    );
    await assertFails(
      updateDoc(doc(trainerDb, 'workoutPlans', 'wp-1'), {
        approvalStatus: 'approved',
      })
    );
  });

  it('allows trainee to access own profile and denies other trainee profiles', async () => {
    const traineeDb = testEnv
      .authenticatedContext('trainee-1', { role: 'trainee' })
      .firestore();

    // Own profile & assigned plan allowed
    await assertSucceeds(getDoc(doc(traineeDb, 'traineeProfiles', 'trainee-1')));
    await assertSucceeds(getDoc(doc(traineeDb, 'workoutPlans', 'wp-1')));
    await assertSucceeds(
      updateDoc(doc(traineeDb, 'traineeProfiles', 'trainee-1'), {
        currentWeightKg: 79.5,
      })
    );

    // Other trainee profile & logs denied
    await assertFails(getDoc(doc(traineeDb, 'traineeProfiles', 'trainee-4')));
    await assertFails(getDoc(doc(traineeDb, 'workoutLogs', 'log-4')));
  });

  it('prevents users from assigning themselves administrator privileges or modifying protected fields', async () => {
    const traineeDb = testEnv
      .authenticatedContext('trainee-1', { role: 'trainee' })
      .firestore();

    await assertFails(
      updateDoc(doc(traineeDb, 'users', 'trainee-1'), {
        role: 'admin',
      })
    );
    await assertFails(
      updateDoc(doc(traineeDb, 'users', 'trainee-1'), {
        status: 'inactive',
      })
    );
    await assertFails(
      setDoc(doc(traineeDb, 'users', 'trainee-new'), {
        role: 'admin',
      })
    );
    await assertFails(
      setDoc(doc(traineeDb, 'aiAnalysisResults', 'ai-1'), {
        traineeId: 'trainee-1',
      })
    );
  });

  it('allows Google self-onboarding strictly as active trainee and blocks staff role self-assignment', async () => {
    const googleDb = testEnv.authenticatedContext('google-user-1', {}).firestore();

    await assertFails(
      setDoc(doc(googleDb, 'users', 'google-user-1'), {
        id: 'google-user-1',
        role: 'admin',
        status: 'active',
      })
    );
    await assertFails(
      setDoc(doc(googleDb, 'users', 'google-user-1'), {
        id: 'google-user-1',
        role: 'trainer',
        status: 'active',
      })
    );
    await assertFails(
      setDoc(doc(googleDb, 'users', 'other-user'), {
        id: 'other-user',
        role: 'trainee',
        status: 'active',
      })
    );

    await assertSucceeds(
      setDoc(doc(googleDb, 'users', 'google-user-1'), {
        id: 'google-user-1',
        name: 'Google Trainee',
        email: 'google.trainee@gmail.com',
        role: 'trainee',
        status: 'active',
        createdAt: '2026-12-21T00:00:00Z',
      })
    );
    await assertSucceeds(
      setDoc(doc(googleDb, 'traineeProfiles', 'google-user-1'), {
        id: 'google-user-1',
        name: 'Google Trainee',
        email: 'google.trainee@gmail.com',
        role: 'trainee',
        status: 'active',
        assignedTrainerId: '',
        heightCm: 170,
        initialWeightKg: 70,
        currentWeightKg: 70,
      })
    );
  });

  it('grants nutrition_professional authorized nutrition access while restricting non-nutrition edits', async () => {
    const nutritionDb = testEnv
      .authenticatedContext('nutrition-1', { role: 'nutrition_professional' })
      .firestore();

    await assertSucceeds(getDoc(doc(nutritionDb, 'nutritionPlans', 'np-1')));
    await assertSucceeds(
      updateDoc(doc(nutritionDb, 'nutritionPlans', 'np-1'), {
        approvalStatus: 'approved',
        approvedByProfessional: 'Dr. Nina Kapoor',
      })
    );
    await assertSucceeds(getDoc(doc(nutritionDb, 'traineeProfiles', 'trainee-1')));

    // Cannot approve workoutPlans or escalate role
    await assertFails(
      updateDoc(doc(nutritionDb, 'workoutPlans', 'wp-1'), {
        approvalStatus: 'approved',
      })
    );
    await assertFails(
      updateDoc(doc(nutritionDb, 'users', 'nutrition-1'), {
        role: 'admin',
      })
    );
  });

  it('enforces Spark-mode roles via users/{uid} without custom claims and blocks inactive accounts', async () => {
    const sparkAdminDb = testEnv.authenticatedContext('admin-1', {}).firestore();
    await assertSucceeds(getDoc(doc(sparkAdminDb, 'traineeProfiles', 'trainee-4')));
    await assertSucceeds(
      setDoc(doc(sparkAdminDb, 'auditLogs', 'audit-spark-1'), {
        id: 'audit-spark-1',
        action: 'WORKOUT_PLAN_APPROVAL',
        actorUid: 'admin-1',
        createdAt: '2026-01-02T00:00:00Z',
      })
    );

    const sparkTraineeDb = testEnv.authenticatedContext('trainee-1', {}).firestore();
    await assertSucceeds(getDoc(doc(sparkTraineeDb, 'traineeProfiles', 'trainee-1')));
    await assertFails(getDoc(doc(sparkTraineeDb, 'traineeProfiles', 'trainee-4')));
    await assertFails(
      updateDoc(doc(sparkTraineeDb, 'users', 'trainee-1'), { role: 'admin' })
    );

    const inactiveDb = testEnv.authenticatedContext('inactive-1', {}).firestore();
    await assertFails(getDoc(doc(inactiveDb, 'workoutPlans', 'wp-1')));
  });

  it('scopes Stage 3 AI collections to assigned trainers/admin/nutritionists and blocks trainee tampering', async () => {
    const trainer1Db = testEnv.authenticatedContext('trainer-1', { role: 'trainer' }).firestore();
    const trainer2Db = testEnv.authenticatedContext('trainer-2', { role: 'trainer' }).firestore();
    const trainee1Db = testEnv.authenticatedContext('trainee-1', { role: 'trainee' }).firestore();

    await assertSucceeds(
      setDoc(doc(trainer1Db, 'aiAnalysisResults', 'anl-1'), {
        id: 'anl-1',
        traineeId: 'trainee-1',
        trainerId: 'trainer-1',
        trend_summary: 'Adherence 80%',
      })
    );
    await assertSucceeds(
      setDoc(doc(trainer1Db, 'reviewActions', 'act-1'), {
        id: 'act-1',
        traineeId: 'trainee-1',
        actorUid: 'trainer-1',
        action: 'accept',
      })
    );
    // Unassigned trainer and trainee cannot write staff AI results or review actions
    await assertFails(
      setDoc(doc(trainer2Db, 'aiAnalysisResults', 'anl-2'), {
        id: 'anl-2',
        traineeId: 'trainee-1',
      })
    );
    await assertFails(
      setDoc(doc(trainee1Db, 'reviewSuggestions', 'sug-hack'), {
        id: 'sug-hack',
        traineeId: 'trainee-1',
      })
    );
    await assertFails(
      setDoc(doc(trainee1Db, 'aiAlerts', 'alt-hack'), {
        id: 'alt-hack',
        traineeId: 'trainee-1',
      })
    );
    // actorUid spoofing guards on auditLogs and reviewActions
    await assertFails(
      setDoc(doc(trainer1Db, 'reviewActions', 'act-spoof'), {
        id: 'act-spoof',
        traineeId: 'trainee-1',
        actorUid: 'admin-1',
        action: 'accept',
      })
    );
    await assertFails(
      setDoc(doc(trainer1Db, 'auditLogs', 'audit-spoof-trainer'), {
        id: 'audit-spoof-trainer',
        actorUid: 'admin-1',
        action: 'ROLE_AI_ASSISTANT_RUN',
        targetCollection: 'aiAnalysisResults',
        targetId: 'anl-1',
      })
    );
    await assertFails(
      setDoc(doc(trainee1Db, 'auditLogs', 'audit-spoof-trainee'), {
        id: 'audit-spoof-trainee',
        actorUid: 'trainee-4',
        action: 'ROLE_AI_ASSISTANT_RUN',
        targetCollection: 'aiAnalysisResults',
        targetId: 'anl-1',
      })
    );
    // Trainee CAN save own trainee-scoped AI session brief and audit log
    await assertSucceeds(
      setDoc(doc(trainee1Db, 'aiAnalysisResults', 'anl-trainee-own'), {
        id: 'anl-trainee-own',
        traineeId: 'trainee-1',
        analyzedByUid: 'trainee-1',
        assistantRole: 'trainee',
      })
    );
    await assertSucceeds(
      setDoc(doc(trainee1Db, 'auditLogs', 'audit-trainee-ai'), {
        id: 'audit-trainee-ai',
        actorUid: 'trainee-1',
        actorRole: 'trainee',
        action: 'ROLE_AI_ASSISTANT_RUN',
        targetCollection: 'aiAnalysisResults',
        targetId: 'anl-trainee-own',
      })
    );
    // Trainee CANNOT impersonate admin/trainer assistantRole or target another trainee
    await assertFails(
      setDoc(doc(trainee1Db, 'aiAnalysisResults', 'anl-trainee-escalated'), {
        id: 'anl-trainee-escalated',
        traineeId: 'trainee-1',
        analyzedByUid: 'trainee-1',
        assistantRole: 'admin',
      })
    );
    // reviewActions is immutable once created
    await assertFails(
      updateDoc(doc(trainer1Db, 'reviewActions', 'act-1'), { action: 'edited' })
    );
  });

  it('rejects past/invalid slots, blocks manual trainer status overrides, and allows trainer detail edits plus automated post-end missed transitions', async () => {
    const trainer1Db = testEnv.authenticatedContext('trainer-1', { role: 'trainer' }).firestore();
    const nowMs = Date.now();
    const futureStartMs = nowMs + 3_600_000;
    const futureEndMs = nowMs + 7_200_000;
    const pastStartMs = nowMs - 7_200_000;
    const pastEndMs = nowMs - 3_600_000;

    // Past slot rejected
    await assertFails(
      setDoc(doc(trainer1Db, 'workoutSchedules', 'sch-past'), {
        id: 'sch-past',
        traineeId: 'trainee-1',
        trainerId: 'trainer-1',
        workoutPlanId: 'wp-1',
        sessionTitle: 'Past Session',
        date: '2026-01-01',
        startTime: '08:00',
        endTime: '09:00',
        startAtMs: pastStartMs,
        endAtMs: pastEndMs,
        status: 'scheduled',
      })
    );

    // Invalid end <= start rejected
    await assertFails(
      setDoc(doc(trainer1Db, 'workoutSchedules', 'sch-reversed'), {
        id: 'sch-reversed',
        traineeId: 'trainee-1',
        trainerId: 'trainer-1',
        workoutPlanId: 'wp-1',
        sessionTitle: 'Reversed Time',
        date: '2099-01-01',
        startTime: '10:00',
        endTime: '09:00',
        startAtMs: futureEndMs,
        endAtMs: futureStartMs,
        status: 'scheduled',
      })
    );

    // Valid future slot allowed for assigned trainee with initial status 'scheduled'
    await assertSucceeds(
      setDoc(doc(trainer1Db, 'workoutSchedules', 'sch-future'), {
        id: 'sch-future',
        traineeId: 'trainee-1',
        trainerId: 'trainer-1',
        workoutPlanId: 'wp-1',
        sessionTitle: 'Future Session',
        date: '2099-01-01',
        startTime: '08:00',
        endTime: '09:00',
        startAtMs: futureStartMs,
        endAtMs: futureEndMs,
        status: 'scheduled',
      })
    );

    // Trainer creating a future session as excused/completed/missed is rejected
    await assertFails(
      setDoc(doc(trainer1Db, 'workoutSchedules', 'sch-future-excused'), {
        id: 'sch-future-excused',
        traineeId: 'trainee-1',
        trainerId: 'trainer-1',
        workoutPlanId: 'wp-1',
        sessionTitle: 'Excused On Create',
        date: '2099-01-01',
        startTime: '08:00',
        endTime: '09:00',
        startAtMs: futureStartMs,
        endAtMs: futureEndMs,
        status: 'excused',
      })
    );

    // Trainer can still edit non-status session details
    await assertSucceeds(
      updateDoc(doc(trainer1Db, 'workoutSchedules', 'sch-future'), {
        location: 'Studio Floor B',
        notes: 'Bring lifting belt',
      })
    );

    // ALL manual trainer status overrides (excused, missed, completed, in_progress) are rejected
    await assertFails(
      updateDoc(doc(trainer1Db, 'workoutSchedules', 'sch-future'), {
        status: 'excused',
        excusedAt: '2099-01-01T08:05:00Z',
        statusTransitionReason: 'Medical appointment',
      })
    );
    await assertFails(
      updateDoc(doc(trainer1Db, 'workoutSchedules', 'sch-future'), {
        status: 'missed',
      })
    );
    await assertFails(
      updateDoc(doc(trainer1Db, 'workoutSchedules', 'sch-future'), {
        status: 'completed',
      })
    );
    await assertFails(
      updateDoc(doc(trainer1Db, 'workoutSchedules', 'sch-future'), {
        status: 'in_progress',
      })
    );

    // Past-ended session: trainer manual completed/excused/in_progress or non-automated missed rejected
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'workoutSchedules', 'sch-ended'), {
        id: 'sch-ended',
        traineeId: 'trainee-1',
        trainerId: 'trainer-1',
        workoutPlanId: 'wp-1',
        sessionTitle: 'Ended Session',
        date: '2026-01-01',
        startTime: '08:00',
        endTime: '09:00',
        startAtMs: pastStartMs,
        endAtMs: pastEndMs,
        status: 'scheduled',
      });
    });

    await assertFails(
      updateDoc(doc(trainer1Db, 'workoutSchedules', 'sch-ended'), {
        status: 'in_progress',
      })
    );
    await assertFails(
      updateDoc(doc(trainer1Db, 'workoutSchedules', 'sch-ended'), {
        status: 'completed',
      })
    );
    await assertFails(
      updateDoc(doc(trainer1Db, 'workoutSchedules', 'sch-ended'), {
        status: 'missed',
        statusTransitionReason: 'Marked missed by coach',
      })
    );

    // Automated post-end system missed transition IS allowed
    await assertSucceeds(
      updateDoc(doc(trainer1Db, 'workoutSchedules', 'sch-ended'), {
        status: 'missed',
        missedAt: new Date(nowMs).toISOString(),
        statusUpdatedAt: new Date(nowMs).toISOString(),
        statusUpdatedBy: 'trainer-1',
        statusTransitionReason: 'Automated transition: scheduled end time passed without completion or excuse.',
      })
    );
  });

  it('allows trainee Start/Complete/Request Excuse strictly inside valid rules and blocks invalid transitions', async () => {
    const trainee1Db = testEnv.authenticatedContext('trainee-1', { role: 'trainee' }).firestore();
    const nowMs = Date.now();

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'workoutSchedules', 'sch-active'), {
        id: 'sch-active',
        traineeId: 'trainee-1',
        trainerId: 'trainer-1',
        workoutPlanId: 'wp-1',
        sessionTitle: 'Active Window Session',
        date: '2026-12-21',
        startTime: '20:00',
        endTime: '21:00',
        startAtMs: nowMs - 60_000,
        endAtMs: nowMs + 3_000_000,
        status: 'scheduled',
      });
      await setDoc(doc(db, 'workoutSchedules', 'sch-too-early'), {
        id: 'sch-too-early',
        traineeId: 'trainee-1',
        trainerId: 'trainer-1',
        workoutPlanId: 'wp-1',
        sessionTitle: 'Too Early Session',
        date: '2099-01-01',
        startTime: '20:00',
        endTime: '21:00',
        startAtMs: nowMs + 7_200_000,
        endAtMs: nowMs + 10_800_000,
        status: 'scheduled',
      });
      await setDoc(doc(db, 'workoutSchedules', 'sch-missed'), {
        id: 'sch-missed',
        traineeId: 'trainee-1',
        trainerId: 'trainer-1',
        workoutPlanId: 'wp-1',
        sessionTitle: 'Missed Session',
        date: '2026-01-01',
        startTime: '08:00',
        endTime: '09:00',
        startAtMs: nowMs - 7_200_000,
        endAtMs: nowMs - 3_600_000,
        status: 'missed',
      });
    });

    // Cannot start too early or start a missed session
    await assertFails(
      updateDoc(doc(trainee1Db, 'workoutSchedules', 'sch-too-early'), {
        status: 'in_progress',
        startedAt: new Date(nowMs).toISOString(),
      })
    );
    await assertFails(
      updateDoc(doc(trainee1Db, 'workoutSchedules', 'sch-missed'), {
        status: 'in_progress',
        startedAt: new Date(nowMs).toISOString(),
      })
    );

    // Trainee cannot submit excuse without reason or on a missed session
    await assertFails(
      updateDoc(doc(trainee1Db, 'workoutSchedules', 'sch-too-early'), {
        status: 'excused',
        excusedAt: new Date(nowMs).toISOString(),
        statusTransitionReason: 'No',
      })
    );
    await assertFails(
      updateDoc(doc(trainee1Db, 'workoutSchedules', 'sch-missed'), {
        status: 'excused',
        excusedAt: new Date(nowMs).toISOString(),
        statusTransitionReason: 'Sick yesterday',
      })
    );

    // Trainee CAN submit an excuse request before session ends with a valid reason
    await assertSucceeds(
      updateDoc(doc(trainee1Db, 'workoutSchedules', 'sch-too-early'), {
        status: 'excused',
        excusedAt: new Date(nowMs).toISOString(),
        statusUpdatedAt: new Date(nowMs).toISOString(),
        statusUpdatedBy: 'trainee-1',
        statusTransitionReason: 'Medical appointment scheduled',
      })
    );
    await assertSucceeds(
      setDoc(doc(trainee1Db, 'auditLogs', 'audit-excuse-1'), {
        id: 'audit-excuse-1',
        action: 'SCHEDULE_EXCUSE_SUBMITTED',
        actorUid: 'trainee-1',
        actorRole: 'trainee',
        targetCollection: 'workoutSchedules',
        targetId: 'sch-too-early',
        createdAt: new Date(nowMs).toISOString(),
      })
    );

    // Valid Start Workout inside active window -> in_progress
    await assertSucceeds(
      updateDoc(doc(trainee1Db, 'workoutSchedules', 'sch-active'), {
        status: 'in_progress',
        startedAt: new Date(nowMs).toISOString(),
        statusUpdatedAt: new Date(nowMs).toISOString(),
        statusUpdatedBy: 'trainee-1',
        statusTransitionReason: 'Workout started by trainee',
      })
    );

    // Trainee can write scoped workout check-in audit log
    await assertSucceeds(
      setDoc(doc(trainee1Db, 'auditLogs', 'audit-start-1'), {
        id: 'audit-start-1',
        action: 'SCHEDULE_WORKOUT_STARTED',
        actorUid: 'trainee-1',
        actorRole: 'trainee',
        targetCollection: 'workoutSchedules',
        targetId: 'sch-active',
        createdAt: new Date(nowMs).toISOString(),
      })
    );

    // Trainee cannot forge non-workout audit log or duplicate-start in_progress
    await assertFails(
      setDoc(doc(trainee1Db, 'auditLogs', 'audit-bad-1'), {
        id: 'audit-bad-1',
        action: 'USER_PROVISIONED',
        actorUid: 'trainee-1',
        targetCollection: 'users',
        targetId: 'trainee-1',
      })
    );
    await assertFails(
      updateDoc(doc(trainee1Db, 'workoutSchedules', 'sch-active'), {
        status: 'in_progress',
      })
    );

    // Valid Complete Workout after starting -> completed
    await assertSucceeds(
      updateDoc(doc(trainee1Db, 'workoutSchedules', 'sch-active'), {
        status: 'completed',
        completedAt: new Date(nowMs + 1000).toISOString(),
        statusUpdatedAt: new Date(nowMs + 1000).toISOString(),
        statusUpdatedBy: 'trainee-1',
        statusTransitionReason: 'Workout completed by trainee',
      })
    );
  });

  it('prevents trainees from spoofing notification target userId values', async () => {
    const trainee1Db = testEnv.authenticatedContext('trainee-1', { role: 'trainee' }).firestore();

    // Trainee can notify self and own assigned trainer
    await assertSucceeds(
      setDoc(doc(trainee1Db, 'notifications', 'notif-self'), {
        id: 'notif-self',
        userId: 'trainee-1',
        title: 'Reminder',
        message: 'Self reminder',
        type: 'info',
        isRead: false,
        createdAt: '2026-12-27T00:00:00Z',
      })
    );
    await assertSucceeds(
      setDoc(doc(trainee1Db, 'notifications', 'notif-own-trainer'), {
        id: 'notif-own-trainer',
        userId: 'trainer-1',
        title: 'Workout completed',
        message: 'Finished session',
        type: 'success',
        isRead: false,
        createdAt: '2026-12-27T00:00:00Z',
      })
    );

    // Trainee cannot spoof notifications for other trainees, unassigned trainers, or admins
    await assertFails(
      setDoc(doc(trainee1Db, 'notifications', 'notif-spoof-trainee'), {
        id: 'notif-spoof-trainee',
        userId: 'trainee-4',
        title: 'Spoof',
        message: 'Fake alert',
        type: 'warning',
        isRead: false,
        createdAt: '2026-12-27T00:00:00Z',
      })
    );
    await assertFails(
      setDoc(doc(trainee1Db, 'notifications', 'notif-spoof-trainer'), {
        id: 'notif-spoof-trainer',
        userId: 'trainer-2',
        title: 'Spoof',
        message: 'Fake alert',
        type: 'warning',
        isRead: false,
        createdAt: '2026-12-27T00:00:00Z',
      })
    );
    // Trainee cannot spoof notifications for other trainees, unassigned trainers, or admins
    await assertFails(
      setDoc(doc(trainee1Db, 'notifications', 'notif-spoof-admin'), {
        id: 'notif-spoof-admin',
        userId: 'admin-1',
        title: 'Spoof',
        message: 'Fake alert',
        type: 'warning',
        isRead: false,
        createdAt: '2026-12-27T00:00:00Z',
      })
    );
  });

  it('restricts trainee nutritionPlans reads strictly to own approved plans', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, 'nutritionPlans', 'np-approved-own'), {
        id: 'np-approved-own',
        name: 'Approved Own Cut',
        createdById: 'trainer-1',
        approvalStatus: 'approved',
        assignedTraineeIds: ['trainee-1'],
      });
      await setDoc(doc(db, 'nutritionPlans', 'np-approved-other'), {
        id: 'np-approved-other',
        name: 'Approved Other Plan',
        createdById: 'trainer-2',
        approvalStatus: 'approved',
        assignedTraineeIds: ['trainee-4'],
      });
      await setDoc(doc(db, 'nutritionPlans', 'np-draft-own'), {
        id: 'np-draft-own',
        name: 'Draft Own Plan',
        createdById: 'trainer-1',
        approvalStatus: 'draft',
        assignedTraineeIds: ['trainee-1'],
      });
    });

    const trainee1Db = testEnv.authenticatedContext('trainee-1', { role: 'trainee' }).firestore();

    // Own approved plan allowed via getDoc and matching compound query
    await assertSucceeds(getDoc(doc(trainee1Db, 'nutritionPlans', 'np-approved-own')));
    const approvedSnap = await assertSucceeds(
      getDocs(
        query(
          collection(trainee1Db, 'nutritionPlans'),
          where('assignedTraineeIds', 'array-contains', 'trainee-1'),
          where('approvalStatus', '==', 'approved')
        )
      )
    );
    assert.deepEqual(
      approvedSnap.docs.map((d) => d.id),
      ['np-approved-own']
    );

    // Unapproved own plans (pending_review / draft), other trainee's approved plan, and unfiltered query denied
    await assertFails(getDoc(doc(trainee1Db, 'nutritionPlans', 'np-1')));
    await assertFails(getDoc(doc(trainee1Db, 'nutritionPlans', 'np-draft-own')));
    await assertFails(getDoc(doc(trainee1Db, 'nutritionPlans', 'np-approved-other')));
    await assertFails(
      getDocs(
        query(
          collection(trainee1Db, 'nutritionPlans'),
          where('assignedTraineeIds', 'array-contains', 'trainee-1')
        )
      )
    );
  });
});

import * as admin from 'firebase-admin';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

if (!admin.apps.length) {
  admin.initializeApp();
}

const db = admin.firestore();

function getAiServiceConfig() {
  const aiServiceUrl = (process.env.AI_SERVICE_URL ?? '').replace(/\/+$/, '');
  if (!aiServiceUrl) {
    throw new HttpsError(
      'failed-precondition',
      'AI_SERVICE_URL is not configured on the Cloud Functions runtime.'
    );
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (process.env.AI_SERVICE_TOKEN) {
    headers['X-Service-Token'] = process.env.AI_SERVICE_TOKEN;
  }
  return { aiServiceUrl, headers };
}

async function ensureAssignedIfTrainer(
  callerUid: string,
  callerRole: string,
  traineeId?: string
): Promise<void> {
  if (callerRole !== 'trainer' || !traineeId) return;
  const snap = await db.collection('traineeProfiles').doc(traineeId).get();
  if (!snap.exists || snap.data()?.assignedTrainerId !== callerUid) {
    throw new HttpsError(
      'permission-denied',
      'Trainers can only run AI analysis for their assigned trainees.'
    );
  }
}

async function writeAiAuditLog(params: {
  action: string;
  actorUid: string;
  actorRole: string;
  targetId: string;
  summary: string;
  metadata?: Record<string, unknown>;
}) {
  await db.collection('auditLogs').add({
    action: params.action,
    actorUid: params.actorUid,
    actorRole: params.actorRole,
    userId: params.actorUid,
    targetCollection: 'aiAnalysisResults',
    targetId: params.targetId,
    summary: params.summary,
    metadata: params.metadata ?? {},
    createdAt: new Date().toISOString(),
  });
}

/**
 * Stage 3 AI Integration Gateway (FastAPI /analyze/progress Bridge)
 */
export const requestStage3AiAnalysis = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication is required.');
  }

  const callerUid = request.auth.uid;
  const callerRole = String(request.auth.token.role ?? '');
  if (
    callerRole !== 'admin' &&
    callerRole !== 'trainer' &&
    callerRole !== 'nutrition_professional'
  ) {
    throw new HttpsError(
      'permission-denied',
      'Only authorized coaching or nutrition staff can request AI analysis.'
    );
  }

  const payload = (request.data ?? {}) as Record<string, unknown>;
  const traineeId = typeof payload.trainee_id === 'string' ? payload.trainee_id : undefined;
  await ensureAssignedIfTrainer(callerUid, callerRole, traineeId);

  const { aiServiceUrl, headers } = getAiServiceConfig();
  const response = await fetch(`${aiServiceUrl}/analyze/progress`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new HttpsError(
      'internal',
      `FastAPI AI service responded with HTTP ${response.status}${errText ? `: ${errText}` : ''}`
    );
  }

  const result = await response.json();
  await writeAiAuditLog({
    action: 'STAGE3_AI_ANALYSIS_RUN',
    actorUid: callerUid,
    actorRole: callerRole,
    targetId: traineeId ?? 'studio',
    summary: `Executed Stage 3 FastAPI progress analysis (${callerRole}).`,
    metadata: { traineeId: traineeId ?? null },
  });
  return result;
});

/**
 * Role-Scoped AI Assistant Gateway (FastAPI /analyze/assistant Bridge)
 *
 * Enforces strict role isolation:
 * - Admin: gym-wide operations brief & flags
 * - Trainer: assigned trainees/logs only (read-only attendance status)
 * - Trainee: strictly own session countdown, cues, excuse draft & streak
 */
export const requestRoleAiAssistant = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication is required.');
  }

  const callerUid = request.auth.uid;
  const callerRole = String(request.auth.token.role ?? '');
  if (callerRole !== 'admin' && callerRole !== 'trainer' && callerRole !== 'trainee') {
    throw new HttpsError(
      'permission-denied',
      'Your role is not authorized to invoke the role-scoped AI assistant.'
    );
  }

  const incoming = (request.data ?? {}) as Record<string, unknown>;
  const requestedRole = String(incoming.role ?? callerRole);
  if (requestedRole !== callerRole) {
    throw new HttpsError(
      'permission-denied',
      'Cross-role AI requests are not allowed.'
    );
  }

  const traineeId =
    callerRole === 'trainee'
      ? callerUid
      : typeof incoming.traineeId === 'string'
        ? incoming.traineeId
        : undefined;
  await ensureAssignedIfTrainer(callerUid, callerRole, traineeId);

  const sanitizedPayload = {
    ...incoming,
    role: callerRole,
    actorUid: callerUid,
    traineeId,
  };

  const { aiServiceUrl, headers } = getAiServiceConfig();
  const response = await fetch(`${aiServiceUrl}/analyze/assistant`, {
    method: 'POST',
    headers,
    body: JSON.stringify(sanitizedPayload),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new HttpsError(
      'internal',
      `FastAPI AI assistant responded with HTTP ${response.status}${errText ? `: ${errText}` : ''}`
    );
  }

  const result = await response.json();
  await writeAiAuditLog({
    action: 'ROLE_AI_ASSISTANT_RUN',
    actorUid: callerUid,
    actorRole: callerRole,
    targetId: traineeId ?? 'studio',
    summary: `Executed ${callerRole} AI assistant brief.`,
    metadata: {
      traineeId: traineeId ?? null,
      assistantRole: callerRole,
    },
  });
  return result;
});

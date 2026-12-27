import { collection, doc, getDoc, getDocs, query, where, writeBatch } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import type {
  AiAlertRecord,
  AiAnalysisRecord,
  AiAssistantRole,
  AiReviewActionRecord,
  AiReviewSuggestion,
  BodyMeasurement,
  FastApiProgressResponse,
  FitnessGoal,
  MealAdherenceSummary,
  MealLog,
  ProgressFeedback,
  ReviewDecisionAction,
  RoleAiAssistantRequest,
  RoleAiAssistantResponse,
  Trainee,
  UserRole,
  WorkoutLog,
  WorkoutPlan,
  WorkoutPlanVersion,
  WorkoutSchedule,
} from '../types';
import {
  addDaysIso,
  formatTimeRange12Hour,
  getTodayIso,
} from '../utils/formatters';
import { getSessionCountdown } from '../utils/scheduleStatus';
import {
  getFirebaseDb,
  getFirebaseFunctions,
  IS_MOCK_DATA_MODE,
  USE_CLOUD_FUNCTIONS,
} from './firebase';
import { resolveCurrentFirebaseUser } from './firebaseService';
import { generateId, getMockDb, saveMockDb } from './mockStore';

const configuredAiServiceUrl = (
  import.meta.env.VITE_AI_SERVICE_URL as string | undefined
)?.trim();

const isLoopbackUrl = (url: string) =>
  /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(url);

const isPublicBrowserHost =
  typeof window !== 'undefined' &&
  window.location.hostname !== 'localhost' &&
  window.location.hostname !== '127.0.0.1';

export const AI_SERVICE_URL =
  configuredAiServiceUrl && !(isPublicBrowserHost && isLoopbackUrl(configuredAiServiceUrl))
    ? configuredAiServiceUrl.replace(/\/+$/, '')
    : import.meta.env.DEV
      ? 'http://127.0.0.1:8000'
      : '';

async function readErrorDetail(response: Response): Promise<string> {
  const raw = (await response.text().catch(() => '')).trim();
  if (!raw) return '';
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  if (contentType.includes('text/html') || /^<(!doctype|html)/i.test(raw)) {
    return 'Server returned an HTML page instead of a JSON API error.';
  }
  return raw.slice(0, 240);
}

async function parseJsonResponse<T>(response: Response, endpointPath: string): Promise<T> {
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  const raw = await response.text();
  const trimmed = raw.trimStart();
  if (
    !contentType.includes('application/json') ||
    /^<(!doctype|html|\?xml)/i.test(trimmed) ||
    trimmed.startsWith('<')
  ) {
    throw new Error(
      `AI service at ${AI_SERVICE_URL}${endpointPath} returned HTML or non-JSON instead of JSON. Verify VITE_AI_SERVICE_URL points to the FastAPI server (not the frontend app URL) or enable Cloud Functions proxy.`
    );
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error(
      `AI service at ${AI_SERVICE_URL}${endpointPath} returned malformed JSON.`
    );
  }
}

const AI_SERVICE_TOKEN = (import.meta.env.VITE_AI_SERVICE_TOKEN as string | undefined) || '';

function computeMealAdherence(
  mealLogs: MealLog[],
  periodStart: string,
  periodEnd: string
): MealAdherenceSummary {
  const inWindow = mealLogs.filter(
    (m) => m.mealDate >= periodStart && m.mealDate <= periodEnd
  );
  const completedMeals = inWindow.filter((m) => m.completed).length;
  const skippedMeals = inWindow.length - completedMeals;
  const mealAdherencePct =
    inWindow.length > 0 ? Math.round((completedMeals / inWindow.length) * 1000) / 10 : null;
  const withCalories = inWindow.filter((m) => typeof m.caloriesActual === 'number');
  const avgLoggedCalories =
    withCalories.length > 0
      ? Math.round(
          withCalories.reduce((acc, m) => acc + (m.caloriesActual ?? 0), 0) / withCalories.length
        )
      : null;

  return {
    totalLoggedMeals: inWindow.length,
    completedMeals,
    skippedMeals,
    mealAdherencePct,
    avgLoggedCalories,
  };
}

function buildFastApiPayload(params: {
  trainee: Trainee;
  periodStart: string;
  periodEnd: string;
  today: string;
  schedules: WorkoutSchedule[];
  workoutLogs: WorkoutLog[];
  measurements: BodyMeasurement[];
  goals: FitnessGoal[];
  feedback: ProgressFeedback[];
}): Record<string, unknown> {
  const { trainee, periodStart, periodEnd, today, schedules, workoutLogs, measurements, goals, feedback } =
    params;

  const measurementHistory = measurements.flatMap((m) => {
    const entries: Array<Record<string, unknown>> = [
      {
        id: `${m.id}-weight`,
        measurement_type: 'WEIGHT',
        value: m.weightKg,
        unit: 'kg',
        measurement_date: m.measurementDate,
      },
      {
        id: `${m.id}-waist`,
        measurement_type: 'WAIST',
        value: m.waistCm,
        unit: 'cm',
        measurement_date: m.measurementDate,
      },
      {
        id: `${m.id}-chest`,
        measurement_type: 'CHEST',
        value: m.chestCm,
        unit: 'cm',
        measurement_date: m.measurementDate,
      },
    ];
    if (typeof m.bodyFatPct === 'number') {
      entries.push({
        id: `${m.id}-bf`,
        measurement_type: 'BODY_FAT',
        value: m.bodyFatPct,
        unit: '%',
        measurement_date: m.measurementDate,
      });
    }
    return entries;
  });

  const mappedGoals: Array<Record<string, unknown>> = [];
  if (typeof trainee.targetWeightKg === 'number') {
    mappedGoals.push({
      id: `primary-weight-${trainee.id}`,
      title: `Body Weight Goal (${trainee.targetWeightKg} kg)`,
      category: 'WEIGHT_MANAGEMENT',
      starting_value: trainee.initialWeightKg,
      target_value: trainee.targetWeightKg,
      current_value: trainee.currentWeightKg,
      unit: 'kg',
    });
  }
  for (const g of goals) {
    if (typeof g.targetWeightKg === 'number') {
      mappedGoals.push({
        id: g.id,
        title: g.title,
        category: 'WEIGHT_MANAGEMENT',
        starting_value: trainee.initialWeightKg,
        target_value: g.targetWeightKg,
        current_value: trainee.currentWeightKg,
        unit: 'kg',
      });
    }
  }

  return {
    trainee_id: trainee.id,
    period_start: periodStart,
    period_end: periodEnd,
    reference_today: today,
    adherence_drop_threshold_pct: 15.0,
    workout_schedule: schedules.map((s) => ({
      id: s.id,
      planned_date: s.date,
      schedule_status: s.status.toUpperCase(),
    })),
    workout_logs: workoutLogs.map((l) => ({
      id: l.id,
      schedule_id: l.scheduleId ?? '',
      log_date: l.workoutDate,
      completion_status: l.status.toUpperCase(),
      duration_min: l.durationMinutes,
      notes: l.traineeNotes ?? l.trainerNotes ?? '',
    })),
    fitness_goals: mappedGoals,
    measurement_history: measurementHistory,
    progress_feedback: feedback.map((f) => ({
      id: f.id,
      feedback_date: f.submittedAt.slice(0, 10),
      comments: f.traineeFeedback,
    })),
  };
}

async function callFastApiProgressEngine(
  payload: Record<string, unknown>
): Promise<{ result: FastApiProgressResponse; source: 'fastapi' | 'cloud-function' }> {
  if (USE_CLOUD_FUNCTIONS) {
    const functions = getFirebaseFunctions();
    const fn = httpsCallable<Record<string, unknown>, FastApiProgressResponse>(
      functions,
      'requestStage3AiAnalysis'
    );
    const res = await fn(payload);
    return { result: res.data, source: 'cloud-function' };
  }

  if (!AI_SERVICE_URL) {
    throw new Error(
      'AI analytics service is not configured for this hosted deployment. Set VITE_AI_SERVICE_URL to a hosted HTTPS FastAPI endpoint or enable Cloud Functions proxy.'
    );
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (AI_SERVICE_TOKEN) {
    headers['X-Service-Token'] = AI_SERVICE_TOKEN;
  }

  let response: Response;
  try {
    response = await fetch(`${AI_SERVICE_URL}/analyze/progress`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error(
      `Unable to reach FastAPI AI service at ${AI_SERVICE_URL}. Start it with "npm --prefix backend run ai:start".`
    );
  }

  if (!response.ok) {
    const detail = await readErrorDetail(response);
    throw new Error(
      `FastAPI AI service returned HTTP ${response.status}${detail ? `: ${detail}` : ''}`
    );
  }

  const result = await parseJsonResponse<FastApiProgressResponse>(
    response,
    '/analyze/progress'
  );
  return { result, source: 'fastapi' };
}

export const aiAnalysisService = {
  async checkHealth(): Promise<{ online: boolean; url: string }> {
    if (!AI_SERVICE_URL) {
      return { online: false, url: '' };
    }
    try {
      const res = await fetch(`${AI_SERVICE_URL}/health`);
      if (!res.ok) return { online: false, url: AI_SERVICE_URL };
      const data = await parseJsonResponse<{ service?: string }>(res, '/health').catch(() => null);
      return {
        online: data?.service === 'pulsetrack-analytics',
        url: AI_SERVICE_URL,
      };
    } catch {
      return { online: false, url: AI_SERVICE_URL };
    }
  },

  async listTraineeHistory(traineeId: string): Promise<AiAnalysisRecord[]> {
    if (IS_MOCK_DATA_MODE) {
      return getMockDb()
        .aiAnalysisResults.filter((r) => r.traineeId === traineeId)
        .sort((a, b) => b.analyzedAt.localeCompare(a.analyzedAt));
    }
    const db = getFirebaseDb();
    const snap = await getDocs(
      query(collection(db, 'aiAnalysisResults'), where('traineeId', '==', traineeId))
    );
    return snap.docs
      .map((d) => ({ ...(d.data() as AiAnalysisRecord), id: d.id }))
      .sort((a, b) => b.analyzedAt.localeCompare(a.analyzedAt));
  },

  async listAlerts(traineeId: string): Promise<AiAlertRecord[]> {
    if (IS_MOCK_DATA_MODE) {
      return getMockDb()
        .aiAlerts.filter((r) => r.traineeId === traineeId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    const db = getFirebaseDb();
    const snap = await getDocs(
      query(collection(db, 'aiAlerts'), where('traineeId', '==', traineeId))
    );
    return snap.docs
      .map((d) => ({ ...(d.data() as AiAlertRecord), id: d.id }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async listReviewSuggestions(traineeId: string): Promise<AiReviewSuggestion[]> {
    if (IS_MOCK_DATA_MODE) {
      return getMockDb()
        .reviewSuggestions.filter((r) => r.traineeId === traineeId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    const db = getFirebaseDb();
    const snap = await getDocs(
      query(collection(db, 'reviewSuggestions'), where('traineeId', '==', traineeId))
    );
    return snap.docs
      .map((d) => ({ ...(d.data() as AiReviewSuggestion), id: d.id }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async listReviewActions(traineeId: string): Promise<AiReviewActionRecord[]> {
    if (IS_MOCK_DATA_MODE) {
      return getMockDb()
        .reviewActions.filter((r) => r.traineeId === traineeId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    const db = getFirebaseDb();
    const snap = await getDocs(
      query(collection(db, 'reviewActions'), where('traineeId', '==', traineeId))
    );
    return snap.docs
      .map((d) => ({ ...(d.data() as AiReviewActionRecord), id: d.id }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async runAnalysis(params: {
    trainee: Trainee;
    periodDays: number;
    schedules: WorkoutSchedule[];
    workoutLogs: WorkoutLog[];
    mealLogs: MealLog[];
    measurements: BodyMeasurement[];
    goals: FitnessGoal[];
    feedback: ProgressFeedback[];
  }): Promise<{
    analysis: AiAnalysisRecord;
    alerts: AiAlertRecord[];
    suggestions: AiReviewSuggestion[];
  }> {
    const today = getTodayIso();
    const periodStart = addDaysIso(-(params.periodDays - 1));
    const periodEnd = today;

    if (IS_MOCK_DATA_MODE) {
      const db = getMockDb();
      const now = new Date().toISOString();
      const inWindowLogs = params.workoutLogs.filter(
        (l) => l.workoutDate >= periodStart && l.workoutDate <= periodEnd
      );
      const completed = inWindowLogs.filter((l) => l.status === 'completed').length;
      const missed = inWindowLogs.filter((l) => l.status === 'missed').length;
      const excused = inWindowLogs.filter((l) => l.status === 'excused').length;
      const unreported = inWindowLogs.filter((l) => l.status === 'unreported').length;
      const eligible = completed + missed + unreported;
      const adherencePct = eligible > 0 ? Math.round((completed / eligible) * 1000) / 10 : null;
      const mealAdherence = computeMealAdherence(params.mealLogs, periodStart, periodEnd);
      const analysisId = generateId('anl');
      const trainerId = params.trainee.assignedTrainerId || 'trainer-1';

      const flags = [];
      if (missed >= 2) {
        flags.push({
          trainee_id: params.trainee.id,
          category: 'REPEATED_MISSED_WORKOUTS',
          priority: missed >= 3 ? ('HIGH' as const) : ('MEDIUM' as const),
          period_label: `${periodStart} to ${periodEnd}`,
          supporting_metrics: { confirmed_missed_workouts: missed },
          supporting_observations: [`${missed} confirmed missed log(s) recorded.`],
          rule_triggered: 'CONFIRMED_MISSED_SESSIONS >= 2',
          explanation: `${params.trainee.name} logged ${missed} missed workout(s) in the selected period.`,
          data_sufficiency: inWindowLogs.length >= 3 ? ('SUFFICIENT' as const) : ('PARTIAL' as const),
          suggested_action: 'Review schedule timing and follow up with trainee (read-only status).',
        });
      }

      const analysisRecord: AiAnalysisRecord = {
        id: analysisId,
        trainee_id: params.trainee.id,
        traineeId: params.trainee.id,
        traineeName: params.trainee.name,
        trainerId,
        analyzedAt: now,
        analyzedByUid: trainerId,
        userId: trainerId,
        assistantRole: 'trainer',
        mealAdherence,
        source: 'mock',
        analysis_period: {
          start: periodStart,
          end: periodEnd,
          label: `${periodStart} to ${periodEnd}`,
        },
        adherence_metrics: {
          window_start: periodStart,
          window_end: periodEnd,
          eligible_planned_workouts: eligible,
          completed_workouts: completed,
          confirmed_missed_workouts: missed,
          excused_workouts: excused,
          unreported_workouts: unreported,
          adherence_percentage: adherencePct,
          average_completed_duration_min: null,
        },
        previous_period_metrics: {
          eligible_planned_workouts: 0,
          completed_workouts: 0,
          adherence_percentage: null,
        },
        adherence_delta: null,
        historical_trend_data: [],
        progress_trends: {
          measurement_trends: {},
          goal_evaluations: [],
        },
        missing_data_indicators: {
          missing_measurements: params.measurements.length === 0,
          missing_progress_updates: params.feedback.length === 0,
          unreported_workouts: unreported,
          data_quality_notes: ['Generated locally in Demo/Mock mode (connect Firebase + FastAPI for live Pandas analysis).'],
        },
        data_sufficiency: inWindowLogs.length >= 3 ? 'SUFFICIENT' : inWindowLogs.length > 0 ? 'PARTIAL' : 'INSUFFICIENT',
        trend_summary: `Demo mode summary: ${completed}/${eligible} completed (${adherencePct !== null ? `${adherencePct}%` : 'N/A'}), ${missed} missed, ${unreported} unreported.`,
        review_flags: flags,
        suggested_trainer_actions: flags.map((f) => f.suggested_action),
        generative_ai_output: {
          overall_summary: `Demo mode summary: ${completed}/${eligible} completed (${adherencePct !== null ? `${adherencePct}%` : 'N/A'}), ${missed} missed, ${unreported} unreported.`,
          main_findings: [
            `Completed ${completed} of ${eligible} eligible workout(s)${adherencePct !== null ? ` (${adherencePct}% adherence).` : '.'}`,
            `Confirmed missed: ${missed}; excused: ${excused}; unreported (kept separate from missed): ${unreported}.`,
          ],
          progress_explanation:
            params.measurements.length > 0
              ? 'Demo mode displays recorded measurements without running Python OLS regression.'
              : 'No body measurement records were available in this window.',
          potential_issues: flags.map((f) => `[${f.priority}] ${f.category}: ${f.explanation}`),
          follow_up_suggestions: flags.map((f) => f.suggested_action),
          data_limitations: [
            'Generated locally in Demo/Mock mode (connect Firebase + FastAPI + optional GEMINI_API_KEY for live Gemini summaries).',
          ],
          provider: 'deterministic_fallback',
          model: null,
          fallback_reason: 'demo_mock_mode',
          disclaimer:
            'This report provides automated fitness monitoring and decision-support insights based solely on verified input data. It does not diagnose medical conditions and does not modify workout or nutrition plans. The trainer makes all final decisions.',
        },
      };

      const alerts: AiAlertRecord[] = [];
      const suggestions: AiReviewSuggestion[] = [];
      for (const flag of flags) {
        const alertId = generateId('alt');
        const sugId = generateId('sug');
        alerts.push({
          id: alertId,
          analysisId,
          traineeId: params.trainee.id,
          traineeName: params.trainee.name,
          trainerId,
          category: flag.category,
          priority: flag.priority,
          periodLabel: flag.period_label,
          explanation: flag.explanation,
          ruleTriggered: flag.rule_triggered,
          supportingObservations: flag.supporting_observations,
          status: 'open',
          createdAt: now,
        });
        suggestions.push({
          id: sugId,
          analysisId,
          alertId,
          traineeId: params.trainee.id,
          traineeName: params.trainee.name,
          trainerId,
          category: flag.category,
          priority: flag.priority,
          periodLabel: flag.period_label,
          ruleTriggered: flag.rule_triggered,
          explanation: flag.explanation,
          supportingObservations: flag.supporting_observations,
          dataSufficiency: flag.data_sufficiency,
          suggestedAction: flag.suggested_action,
          status: 'pending',
          createdAt: now,
        });
      }

      db.aiAnalysisResults.unshift(analysisRecord);
      db.aiAlerts.unshift(...alerts);
      db.reviewSuggestions.unshift(...suggestions);
      db.auditLogs.unshift({
        id: generateId('audit'),
        action: 'STAGE3_AI_ANALYSIS_RUN',
        actorUid: trainerId,
        actorRole: 'trainer',
        targetCollection: 'aiAnalysisResults',
        targetId: analysisId,
        summary: `Ran demo AI analysis for ${params.trainee.name} (${flags.length} flag(s)).`,
        createdAt: now,
      });
      saveMockDb(db);
      return { analysis: analysisRecord, alerts, suggestions };
    }

    const caller = await resolveCurrentFirebaseUser();
    if (!caller) {
      throw new Error('Authentication required to run AI analysis.');
    }

    const payload = buildFastApiPayload({
      trainee: params.trainee,
      periodStart,
      periodEnd,
      today,
      schedules: params.schedules,
      workoutLogs: params.workoutLogs,
      measurements: params.measurements,
      goals: params.goals,
      feedback: params.feedback,
    });

    const { result, source } = await callFastApiProgressEngine(payload);
    const mealAdherence = computeMealAdherence(params.mealLogs, periodStart, periodEnd);

    const db = getFirebaseDb();
    const now = new Date().toISOString();
    const analysisRef = doc(collection(db, 'aiAnalysisResults'));
    const trainerId = params.trainee.assignedTrainerId || caller.user.id;

    const analysisRecord: AiAnalysisRecord = {
      ...result,
      id: analysisRef.id,
      traineeId: params.trainee.id,
      traineeName: params.trainee.name,
      trainerId,
      analyzedAt: now,
      analyzedByUid: caller.user.id,
      userId: caller.user.id,
      assistantRole: caller.user.role === 'admin' ? 'admin' : 'trainer',
      mealAdherence,
      source,
    };

    const batch = writeBatch(db);
    batch.set(analysisRef, analysisRecord);

    // Resolve previously open suggestions/alerts for this trainee before recording fresh flags
    const [existingAlerts, existingSuggestions] = await Promise.all([
      this.listAlerts(params.trainee.id),
      this.listReviewSuggestions(params.trainee.id),
    ]);
    for (const oldAlert of existingAlerts) {
      if (oldAlert.status === 'open') {
        batch.update(doc(db, 'aiAlerts', oldAlert.id), {
          status: 'resolved',
          resolvedAt: now,
        });
      }
    }
    for (const oldSug of existingSuggestions) {
      if (oldSug.status === 'pending') {
        batch.update(doc(db, 'reviewSuggestions', oldSug.id), {
          status: 'rejected',
          decisionReason: 'Superseded by newer FastAPI analysis run.',
          reviewedAt: now,
        });
      }
    }

    const alerts: AiAlertRecord[] = [];
    const suggestions: AiReviewSuggestion[] = [];

    for (const flag of result.review_flags) {
      const alertRef = doc(collection(db, 'aiAlerts'));
      const sugRef = doc(collection(db, 'reviewSuggestions'));

      const alertItem: AiAlertRecord = {
        id: alertRef.id,
        analysisId: analysisRef.id,
        traineeId: params.trainee.id,
        traineeName: params.trainee.name,
        trainerId,
        category: flag.category,
        priority: flag.priority,
        periodLabel: flag.period_label,
        explanation: flag.explanation,
        ruleTriggered: flag.rule_triggered,
        supportingObservations: flag.supporting_observations,
        status: 'open',
        createdAt: now,
      };

      const sugItem: AiReviewSuggestion = {
        id: sugRef.id,
        analysisId: analysisRef.id,
        alertId: alertRef.id,
        traineeId: params.trainee.id,
        traineeName: params.trainee.name,
        trainerId,
        category: flag.category,
        priority: flag.priority,
        periodLabel: flag.period_label,
        ruleTriggered: flag.rule_triggered,
        explanation: flag.explanation,
        supportingObservations: flag.supporting_observations,
        dataSufficiency: flag.data_sufficiency,
        suggestedAction: flag.suggested_action,
        status: 'pending',
        createdAt: now,
      };

      alerts.push(alertItem);
      suggestions.push(sugItem);
      batch.set(alertRef, alertItem);
      batch.set(sugRef, sugItem);
    }

    if (alerts.some((a) => a.priority === 'HIGH')) {
      const notifRef = doc(collection(db, 'notifications'));
      batch.set(notifRef, {
        id: notifRef.id,
        userId: trainerId,
        title: `High-priority AI alert: ${params.trainee.name}`,
        message: alerts.find((a) => a.priority === 'HIGH')?.explanation ?? result.trend_summary,
        type: 'warning',
        isRead: false,
        createdAt: now,
        link: '/ai-insights',
      });
    }

    const auditRef = doc(collection(db, 'auditLogs'));
    batch.set(auditRef, {
      id: auditRef.id,
      action: 'STAGE3_AI_ANALYSIS_RUN',
      actorUid: caller.user.id,
      actorRole: caller.user.role,
      targetCollection: 'aiAnalysisResults',
      targetId: analysisRef.id,
      summary: `Ran FastAPI progress analysis for ${params.trainee.name} (${result.review_flags.length} flag(s)).`,
      metadata: {
        traineeId: params.trainee.id,
        dataSufficiency: result.data_sufficiency,
        flagsCount: result.review_flags.length,
      },
      createdAt: now,
    });

    await batch.commit();
    return { analysis: analysisRecord, alerts, suggestions };
  },

  async decideSuggestion(params: {
    suggestion: AiReviewSuggestion;
    action: ReviewDecisionAction;
    reason: string;
    workoutPlanId?: string;
    updatedPlanNotes?: string;
  }): Promise<{ actionRecord: AiReviewActionRecord; resultingPlanVersion?: number }> {
    if (IS_MOCK_DATA_MODE) {
      const db = getMockDb();
      const now = new Date().toISOString();
      const nextStatus =
        params.action === 'accept'
          ? 'accepted'
          : params.action === 'edit'
            ? 'edited'
            : 'rejected';
      const sug = db.reviewSuggestions.find((s) => s.id === params.suggestion.id);
      if (sug) {
        sug.status = nextStatus;
        sug.decision = params.action;
        sug.decisionReason = params.reason;
        sug.reviewedAt = now;
        sug.reviewedBy = 'Demo Reviewer';
      }
      if (params.suggestion.alertId) {
        const alt = db.aiAlerts.find((a) => a.id === params.suggestion.alertId);
        if (alt) {
          alt.status = 'resolved';
          alt.resolvedAt = now;
        }
      }
      const actionRecord: AiReviewActionRecord = {
        id: generateId('act'),
        suggestionId: params.suggestion.id,
        analysisId: params.suggestion.analysisId,
        traineeId: params.suggestion.traineeId,
        actorUid: 'demo-reviewer',
        actorName: 'Demo Reviewer',
        actorRole: 'trainer',
        action: params.action,
        reason: params.reason,
        createdAt: now,
      };
      db.reviewActions.unshift(actionRecord);
      saveMockDb(db);
      return { actionRecord };
    }

    const caller = await resolveCurrentFirebaseUser();
    if (!caller) {
      throw new Error('Authentication required to record a review decision.');
    }

    const db = getFirebaseDb();
    const now = new Date().toISOString();
    const batch = writeBatch(db);
    let resultingPlanVersion: number | undefined;

    if (
      (params.action === 'accept' || params.action === 'edit') &&
      params.workoutPlanId
    ) {
      const planRef = doc(db, 'workoutPlans', params.workoutPlanId);
      const planSnap = await getDoc(planRef);
      if (planSnap.exists()) {
        const existingPlan = planSnap.data() as WorkoutPlan;
        const canTrainerEditPlan =
          caller.user.role === 'admin' || existingPlan.createdById === caller.user.id;
        if (canTrainerEditPlan) {
          const nextVersion = (existingPlan.version ?? 1) + 1;
          resultingPlanVersion = nextVersion;
          const versionRef = doc(collection(db, 'workoutPlanVersions'));
          const versionEntry: WorkoutPlanVersion = {
            id: versionRef.id,
            planId: existingPlan.id,
            version: nextVersion,
            updatedAt: now,
            updatedBy: caller.user.name,
            changeSummary:
              params.action === 'accept'
                ? `Accepted AI suggestion (${params.suggestion.category}): ${params.reason}`
                : `Edited plan note after AI review (${params.suggestion.category}): ${params.reason}`,
          };

          batch.set(versionRef, versionEntry);
          batch.update(planRef, {
            notes:
              params.updatedPlanNotes?.trim() ||
              `${existingPlan.notes ? `${existingPlan.notes}\n` : ''}[Review ${now.slice(0, 10)}] ${params.reason}`,
            version: nextVersion,
            versionHistory: [...(existingPlan.versionHistory ?? []), versionEntry],
            updatedAt: now,
            updatedBy: caller.user.id,
          });
        }
      }
    }

    const nextStatus =
      params.action === 'accept'
        ? 'accepted'
        : params.action === 'edit'
          ? 'edited'
          : 'rejected';

    batch.update(doc(db, 'reviewSuggestions', params.suggestion.id), {
      status: nextStatus,
      decision: params.action,
      decisionReason: params.reason,
      reviewedBy: caller.user.name,
      reviewedAt: now,
      ...(resultingPlanVersion !== undefined ? { resultingPlanVersion } : {}),
    });

    if (params.suggestion.alertId) {
      batch.update(doc(db, 'aiAlerts', params.suggestion.alertId), {
        status: 'resolved',
        resolvedAt: now,
      });
    }

    const actionRef = doc(collection(db, 'reviewActions'));
    const actionRecord: AiReviewActionRecord = {
      id: actionRef.id,
      suggestionId: params.suggestion.id,
      analysisId: params.suggestion.analysisId,
      traineeId: params.suggestion.traineeId,
      actorUid: caller.user.id,
      actorName: caller.user.name,
      actorRole: caller.user.role as UserRole,
      action: params.action,
      reason: params.reason,
      ...(params.workoutPlanId ? { planId: params.workoutPlanId } : {}),
      ...(resultingPlanVersion !== undefined ? { resultingPlanVersion } : {}),
      createdAt: now,
    };
    batch.set(actionRef, actionRecord);

    const auditRef = doc(collection(db, 'auditLogs'));
    batch.set(auditRef, {
      id: auditRef.id,
      action: `STAGE3_REVIEW_${params.action.toUpperCase()}`,
      actorUid: caller.user.id,
      actorRole: caller.user.role,
      targetCollection: 'reviewSuggestions',
      targetId: params.suggestion.id,
      summary: `${caller.user.name} ${nextStatus} AI suggestion (${params.suggestion.category}) for ${params.suggestion.traineeName}: ${params.reason}`,
      metadata: {
        suggestionId: params.suggestion.id,
        traineeId: params.suggestion.traineeId,
        resultingPlanVersion: resultingPlanVersion ?? null,
      },
      createdAt: now,
    });

    await batch.commit();
    return { actionRecord, resultingPlanVersion };
  },
};

function buildLocalRoleAssistantResponse(
  req: RoleAiAssistantRequest
): RoleAiAssistantResponse {
  const nowIso = req.referenceNowIso ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso) || Date.now();
  const logs = req.workoutLogs ?? [];
  const schedules = req.workoutSchedules ?? [];

  if (req.role === 'admin') {
    const completed = logs.filter((l) => l.status === 'completed').length;
    const missed = logs.filter((l) => l.status === 'missed').length;
    const excused = logs.filter((l) => l.status === 'excused').length;
    const unreported = logs.filter((l) => l.status === 'unreported').length;
    const denom = completed + missed;
    const rate = denom > 0 ? Math.round((completed / denom) * 1000) / 10 : null;
    const totalTrainees = req.totalTrainees ?? 0;
    const activeTrainees = req.activeTrainees ?? 0;
    const totalTrainers = req.totalTrainers ?? 0;
    const pendingFlags = req.pendingReviewFlags ?? 0;
    const auditLogCount = req.auditLogCount ?? 0;
    const missedSchedules = schedules
      .filter((s) => s.status === 'missed')
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
    const latestMissed = missedSchedules[missedSchedules.length - 1];

    return {
      role: 'admin',
      headline: 'Studio-Wide AI Operations Brief',
      summary: `Studio tracks ${activeTrainees}/${totalTrainees} active trainees across ${totalTrainers} trainer(s). Completion sits at ${rate !== null ? `${rate}%` : 'N/A'} (${completed} completed, ${missed} missed, ${excused} excused, ${unreported} unreported) with ${pendingFlags} pending review flag(s).`,
      highlights: [
        `Active trainees: ${activeTrainees}/${totalTrainees}`,
        `Audit trail entries: ${auditLogCount}`,
        `Missed scheduled slots: ${missedSchedules.length}`,
      ],
      alerts: [
        ...(pendingFlags > 0
          ? [
              {
                severity: pendingFlags >= 3 ? ('HIGH' as const) : ('MEDIUM' as const),
                category: 'PENDING_FLAGS',
                title: `${pendingFlags} review flag(s) pending`,
                detail: 'AI never alters approved plans automatically; confirm trainer review in AI Insights.',
              },
            ]
          : []),
        ...(missedSchedules.length >= 2 && latestMissed
          ? [
              {
                severity: 'MEDIUM' as const,
                category: 'MISSED_SESSIONS',
                title: `${missedSchedules.length} missed scheduled session(s)`,
                detail: `Latest missed: ${latestMissed.traineeName} (${latestMissed.date} ${formatTimeRange12Hour(latestMissed.startTime, latestMissed.endTime)}).`,
              },
            ]
          : []),
      ],
      drafts: [
        {
          id: 'admin-digest',
          kind: 'admin_summary',
          title: 'Admin Operations Digest',
          body: `PulseTrack check-in: ${activeTrainees} active trainees, ${totalTrainers} coaches, ${completed} completed workouts, ${missed} missed, ${pendingFlags} open review flags.`,
        },
      ],
      gymWideStats: {
        totalTrainees,
        activeTrainees,
        totalTrainers,
        completedLogs: completed,
        missedLogs: missed,
        excusedLogs: excused,
        unreportedLogs: unreported,
        completionRatePct: rate,
        pendingReviewFlags: pendingFlags,
        auditLogCount,
      },
      dataSufficiency: logs.length >= 5 ? 'SUFFICIENT' : logs.length > 0 ? 'PARTIAL' : 'INSUFFICIENT',
      generatedAt: nowIso,
      source: 'mock',
    };
  }

  if (req.role === 'trainer') {
    const label = req.traineeName || 'Assigned Roster';
    const completed = logs.filter((l) => l.status === 'completed').length;
    const missedLogs = logs.filter((l) => l.status === 'missed');
    const missedSchedules = schedules
      .filter((s) => s.status === 'missed')
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
    const latestMissed = missedSchedules[missedSchedules.length - 1];
    const readOnlyNotice =
      'Attendance status is strictly read-only for trainers and updates automatically from trainee check-ins or scheduled end times.';

    const liftMap = new Map<string, Array<{ date: string; weight: number }>>();
    for (const log of logs) {
      if (log.status !== 'completed') continue;
      for (const detail of log.actualDetails ?? []) {
        if (detail.weightKg && detail.weightKg > 0) {
          const arr = liftMap.get(detail.exerciseName) ?? [];
          arr.push({ date: log.workoutDate, weight: detail.weightKg });
          liftMap.set(detail.exerciseName, arr);
        }
      }
    }
    const stalled: Array<{ name: string; weight: number; count: number }> = [];
    for (const [name, entries] of liftMap.entries()) {
      if (entries.length < 2) continue;
      const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date)).slice(-3);
      if (sorted[sorted.length - 1].weight <= sorted[0].weight) {
        stalled.push({ name, weight: sorted[sorted.length - 1].weight, count: sorted.length });
      }
    }

    const slotText = latestMissed
      ? `${latestMissed.date} ${formatTimeRange12Hour(latestMissed.startTime, latestMissed.endTime)}`
      : 'recent sessions';

    return {
      role: 'trainer',
      headline: `Trainer Log Assistant — ${label}`,
      summary: `Reviewed ${logs.length} workout log(s) for ${label}: ${completed} completed, ${missedLogs.length} missed, ${missedSchedules.length} missed schedule slot(s), ${stalled.length} stalled lift(s).`,
      highlights: [
        `Completed logs: ${completed}`,
        `Missed logs: ${missedLogs.length} • Missed slots: ${missedSchedules.length}`,
        `Stalled lifts: ${stalled.length}`,
      ],
      alerts: [
        ...(missedSchedules.length >= 2 || missedLogs.length >= 2
          ? [
              {
                severity: 'HIGH' as const,
                category: 'REPEATED_MISSED_SESSIONS',
                title: `Repeated missed sessions (${Math.max(missedSchedules.length, missedLogs.length)})`,
                detail: `Most recent missed slot: ${slotText}.`,
                readOnlyNotice,
              },
            ]
          : []),
        ...stalled.slice(0, 2).map((s) => ({
          severity: 'LOW' as const,
          category: 'STALLED_LIFT',
          title: `Plateau watch: ${s.name}`,
          detail: `Last ${s.count} sessions stayed at or below ${s.weight} kg.`,
          readOnlyNotice,
        })),
      ],
      drafts: [
        ...(missedSchedules.length >= 2 || missedLogs.length >= 2
          ? [
              {
                id: 'trainer-missed-followup',
                kind: 'follow_up' as const,
                title: 'Follow-Up Message Draft (12-hour AM/PM)',
                timeRange12h: latestMissed
                  ? formatTimeRange12Hour(latestMissed.startTime, latestMissed.endTime)
                  : undefined,
                body: `Hi ${label}, I noticed the missed session (${slotText}). Let me know if we should adjust your training window.`,
              },
            ]
          : []),
        {
          id: 'trainer-progression-note',
          kind: 'progression_note',
          title: stalled[0] ? `Progression Note — ${stalled[0].name}` : 'Progression Note Draft',
          body: stalled[0]
            ? `Hold ${stalled[0].weight} kg on ${stalled[0].name}, add +1 rep per set with controlled tempo, then progress +2.5 kg.`
            : `Keep consistent tempo across ${completed} completed session(s) and confirm RPE 7–8 before adding load.`,
        },
      ],
      readOnlyStatusNotice: readOnlyNotice,
      dataSufficiency: logs.length >= 4 ? 'SUFFICIENT' : logs.length > 0 ? 'PARTIAL' : 'INSUFFICIENT',
      generatedAt: nowIso,
      source: 'mock',
    };
  }

  const target = [...schedules].sort((a, b) => {
    const rank = { in_progress: 0, scheduled: 1, completed: 2, excused: 3, missed: 4 };
    const diff = rank[a.status] - rank[b.status];
    return diff !== 0 ? diff : `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`);
  })[0];

  const countdown = target
    ? getSessionCountdown(target, logs, nowMs, schedules, req.earlyGraceMinutes)
    : null;
  const completedCount = logs.filter((l) => l.status === 'completed').length;
  const missedCount = logs.filter((l) => l.status === 'missed').length;
  const excusedCount = logs.filter((l) => l.status === 'excused').length;
  const denom = completedCount + missedCount;
  const streak = {
    currentStreak: completedCount,
    completedLast30Days: completedCount,
    missedLast30Days: missedCount,
    excusedLast30Days: excusedCount,
    completionRatePct: denom > 0 ? Math.round((completedCount / denom) * 1000) / 10 : null,
  };

  return {
    role: 'trainee',
    headline: 'Personal Session Coach & Check-In Prep',
    summary: countdown
      ? `${countdown.sessionTitle} (${countdown.timeRange12h}): ${countdown.summary}`
      : 'No upcoming session scheduled yet. Stay active and log your workouts.',
    highlights: [
      `Streak: ${streak.currentStreak} session(s)`,
      `Completion: ${streak.completionRatePct !== null ? `${streak.completionRatePct}%` : 'N/A'}`,
      countdown ? `Window: ${countdown.timeRange12h}` : 'No active session',
    ],
    alerts: [],
    drafts:
      target && countdown && (countdown.phase === 'early_wait' || countdown.phase === 'check_in_open')
        ? [
            {
              id: 'trainee-excuse-draft',
              kind: 'excuse_note',
              title: 'Excuse Note Draft',
              timeRange12h: countdown.timeRange12h,
              body: `Unable to attend "${target.sessionTitle}" on ${target.date} (${countdown.timeRange12h}) due to a scheduling conflict.`,
            },
          ]
        : [],
    cues: target
      ? {
          sessionTitle: req.workoutPlan?.name || target.sessionTitle,
          timeRange12h: formatTimeRange12Hour(target.startTime, target.endTime),
          warmUp: [
            '5 min easy cardio to raise heart rate',
            'Dynamic joint mobility + 1 light ramp-up set',
          ],
          formCues: [
            'Brace your core and control each rep through full range of motion',
            'Stop sets with 1–2 reps in reserve if form starts breaking',
          ],
          restPacing: 'Aim for 60–90s rest on accessories and 90–150s on main lifts.',
          coolDown: ['3 min easy walk and gentle stretching', 'Hydrate and log your completed session'],
        }
      : null,
    countdown,
    streak,
    dataSufficiency: logs.length >= 3 ? 'SUFFICIENT' : logs.length > 0 ? 'PARTIAL' : 'INSUFFICIENT',
    generatedAt: nowIso,
    source: 'mock',
  };
}

export const roleAiService = {
  async runRoleAssistant(req: RoleAiAssistantRequest): Promise<RoleAiAssistantResponse> {
    if (IS_MOCK_DATA_MODE) {
      const response = buildLocalRoleAssistantResponse(req);
      const db = getMockDb();
      db.auditLogs.unshift({
        id: generateId('audit'),
        action: 'ROLE_AI_ASSISTANT_RUN',
        actorUid: req.actorUid,
        actorRole: req.role,
        targetCollection: 'aiAnalysisResults',
        targetId: req.traineeId ?? 'studio',
        summary: `Executed ${req.role} AI assistant brief (demo mode).`,
        metadata: { userId: req.actorUid, assistantRole: req.role },
        createdAt: response.generatedAt,
      });
      saveMockDb(db);
      return response;
    }

    const caller = await resolveCurrentFirebaseUser();
    if (!caller) {
      throw new Error('Authentication required to run the AI assistant.');
    }

    const enforcedRole: AiAssistantRole =
      caller.user.role === 'admin'
        ? 'admin'
        : caller.user.role === 'trainer'
          ? 'trainer'
          : 'trainee';

    const scopedReq: RoleAiAssistantRequest = {
      ...req,
      role: enforcedRole,
      actorUid: caller.user.id,
      actorName: caller.user.name,
      traineeId: enforcedRole === 'trainee' ? caller.user.id : req.traineeId,
      referenceNowIso: req.referenceNowIso ?? new Date().toISOString(),
    };

    let result: RoleAiAssistantResponse;
    if (USE_CLOUD_FUNCTIONS) {
      const functions = getFirebaseFunctions();
      const fn = httpsCallable<RoleAiAssistantRequest, RoleAiAssistantResponse>(
        functions,
        'requestRoleAiAssistant'
      );
      const res = await fn(scopedReq);
      result = { ...res.data, source: 'cloud-function' };
    } else {
      if (!AI_SERVICE_URL) {
        throw new Error(
          'AI analytics service is not configured for this hosted deployment. Set VITE_AI_SERVICE_URL to a hosted HTTPS FastAPI endpoint or enable Cloud Functions proxy.'
        );
      }
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (AI_SERVICE_TOKEN) {
        headers['X-Service-Token'] = AI_SERVICE_TOKEN;
      }
      let response: Response;
      try {
        response = await fetch(`${AI_SERVICE_URL}/analyze/assistant`, {
          method: 'POST',
          headers,
          body: JSON.stringify(scopedReq),
        });
      } catch {
        throw new Error(
          `Unable to reach FastAPI AI service at ${AI_SERVICE_URL}. Start it with "npm --prefix backend run ai:start".`
        );
      }
      if (!response.ok) {
        const detail = await readErrorDetail(response);
        throw new Error(
          `FastAPI AI assistant returned HTTP ${response.status}${detail ? `: ${detail}` : ''}`
        );
      }
      const data = await parseJsonResponse<RoleAiAssistantResponse>(
        response,
        '/analyze/assistant'
      );
      result = { ...data, source: 'fastapi' };

      const db = getFirebaseDb();
      const auditRef = doc(collection(db, 'auditLogs'));
      const batch = writeBatch(db);
      batch.set(auditRef, {
        id: auditRef.id,
        action: 'ROLE_AI_ASSISTANT_RUN',
        actorUid: caller.user.id,
        actorRole: caller.user.role,
        userId: caller.user.id,
        targetCollection: 'aiAnalysisResults',
        targetId: scopedReq.traineeId ?? 'studio',
        summary: `Executed ${enforcedRole} AI assistant brief.`,
        metadata: {
          userId: caller.user.id,
          assistantRole: enforcedRole,
          traineeId: scopedReq.traineeId ?? null,
        },
        createdAt: new Date().toISOString(),
      });
      await batch.commit();
    }

    return result;
  },
};

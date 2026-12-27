import {
  Activity,
  AlertTriangle,
  Brain,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Play,
  ShieldCheck,
  Sparkles,
  Utensils,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  Modal,
  PageHeader,
  Select,
  StatCard,
  StatusBadge,
  Textarea,
  notify,
} from '../../components/ui';
import { RoleAiAssistantPanel } from '../../components/ai/RoleAiAssistantPanel';
import { useAuth } from '../../context/useAuth';
import { aiAnalysisService } from '../../services/aiService';
import {
  auditLogService,
  feedbackService,
  fitnessGoalService,
  mealLogService,
  measurementService,
  scheduleService,
  traineeService,
  trainerService,
  workoutLogService,
  workoutPlanService,
} from '../../services/apiService';
import type {
  AiAnalysisRecord,
  AiReviewActionRecord,
  AiReviewSuggestion,
  ReviewDecisionAction,
  Trainee,
  WorkoutLog,
  WorkoutPlan,
  WorkoutSchedule,
} from '../../types';
import { formatDateTime } from '../../utils/formatters';

function getPriorityTone(priority: 'HIGH' | 'MEDIUM' | 'LOW') {
  if (priority === 'HIGH') return 'error' as const;
  if (priority === 'MEDIUM') return 'warning' as const;
  return 'info' as const;
}

function getSufficiencyTone(sufficiency: 'SUFFICIENT' | 'PARTIAL' | 'INSUFFICIENT') {
  if (sufficiency === 'SUFFICIENT') return 'success' as const;
  if (sufficiency === 'PARTIAL') return 'warning' as const;
  return 'error' as const;
}

function getSuggestionStatusTone(status: AiReviewSuggestion['status']) {
  if (status === 'accepted' || status === 'edited') return 'success' as const;
  if (status === 'rejected') return 'neutral' as const;
  return 'warning' as const;
}

export function AiInsightsPage() {
  const { user } = useAuth();
  const userId = user?.id;
  const userRole = user?.role;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fastApiOnline, setFastApiOnline] = useState<boolean | null>(null);

  const [trainees, setTrainees] = useState<Trainee[]>([]);
  const [selectedTraineeId, setSelectedTraineeId] = useState<string>('');
  const [periodDays, setPeriodDays] = useState<number>(30);
  const [scopedSchedules, setScopedSchedules] = useState<WorkoutSchedule[]>([]);
  const [scopedLogs, setScopedLogs] = useState<WorkoutLog[]>([]);
  const [studioTrainerCount, setStudioTrainerCount] = useState<number>(0);
  const [studioAuditCount, setStudioAuditCount] = useState<number>(0);

  const [running, setRunning] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [history, setHistory] = useState<AiAnalysisRecord[]>([]);
  const [activeAnalysis, setActiveAnalysis] = useState<AiAnalysisRecord | null>(null);
  const [suggestions, setSuggestions] = useState<AiReviewSuggestion[]>([]);
  const [actionsHistory, setActionsHistory] = useState<AiReviewActionRecord[]>([]);
  const [traineePlan, setTraineePlan] = useState<WorkoutPlan | null>(null);

  // Human-in-the-loop review modal state
  const [reviewTarget, setReviewTarget] = useState<{
    suggestion: AiReviewSuggestion;
    action: ReviewDecisionAction;
  } | null>(null);
  const [decisionReason, setDecisionReason] = useState('');
  const [updatedPlanNotes, setUpdatedPlanNotes] = useState('');
  const [submittingDecision, setSubmittingDecision] = useState(false);

  const loadTraineeWorkspace = useCallback(async (tid: string) => {
    if (!tid) return;
    const [hist, sugs, acts, wpRes] = await Promise.all([
      aiAnalysisService.listTraineeHistory(tid),
      aiAnalysisService.listReviewSuggestions(tid),
      aiAnalysisService.listReviewActions(tid),
      workoutPlanService.list(),
    ]);
    setHistory(hist);
    setActiveAnalysis(hist[0] ?? null);
    setSuggestions(sugs);
    setActionsHistory(acts);
    setTraineePlan(
      wpRes.data.find((p) => p.assignedTraineeIds.includes(tid)) ?? null
    );
  }, []);

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tRes, health, sRes, lRes, trRes, audRes] = await Promise.all([
        traineeService.list(),
        aiAnalysisService.checkHealth(),
        scheduleService.list(),
        workoutLogService.list(),
        userRole === 'admin'
          ? trainerService.list()
          : Promise.resolve({ data: [] }),
        userRole === 'admin'
          ? auditLogService.list(100)
          : Promise.resolve({ data: [] }),
      ]);
      const visible =
        userRole === 'trainer' && userId
          ? tRes.data.filter((t) => t.assignedTrainerId === userId)
          : userRole === 'trainee' && userId
            ? tRes.data.filter((t) => t.id === userId)
            : tRes.data;
      setTrainees(visible);
      setScopedSchedules(
        userRole === 'trainer' && userId
          ? sRes.data.filter((s) => s.trainerId === userId)
          : userRole === 'trainee' && userId
            ? sRes.data.filter((s) => s.traineeId === userId)
            : sRes.data
      );
      setScopedLogs(
        userRole === 'trainer' && userId
          ? lRes.data.filter((l) => l.trainerId === userId)
          : userRole === 'trainee' && userId
            ? lRes.data.filter((l) => l.traineeId === userId)
            : lRes.data
      );
      setStudioTrainerCount(trRes.data.length);
      setStudioAuditCount(audRes.data.length);
      setFastApiOnline(health.online);
      const firstId = userRole === 'trainee' && userId ? userId : visible[0]?.id ?? '';
      setSelectedTraineeId(firstId);
      if (firstId && userRole !== 'trainee') {
        await loadTraineeWorkspace(firstId);
      } else if (firstId && userRole === 'trainee') {
        const [hist, wpRes] = await Promise.all([
          aiAnalysisService.listTraineeHistory(firstId),
          workoutPlanService.list(),
        ]);
        setHistory(hist);
        setActiveAnalysis(hist[0] ?? null);
        setTraineePlan(wpRes.data.find((p) => p.assignedTraineeIds.includes(firstId)) ?? null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load AI insights.');
    } finally {
      setLoading(false);
    }
  }, [loadTraineeWorkspace, userId, userRole]);

  useEffect(() => {
    let active = true;
    Promise.all([
      traineeService.list(),
      aiAnalysisService.checkHealth(),
      scheduleService.list(),
      workoutLogService.list(),
      userRole === 'admin'
        ? trainerService.list()
        : Promise.resolve({ data: [] }),
      userRole === 'admin'
        ? auditLogService.list(100)
        : Promise.resolve({ data: [] }),
    ])
      .then(async ([tRes, health, sRes, lRes, trRes, audRes]) => {
        if (!active) return;
        const visible =
          userRole === 'trainer' && userId
            ? tRes.data.filter((t) => t.assignedTrainerId === userId)
            : userRole === 'trainee' && userId
              ? tRes.data.filter((t) => t.id === userId)
              : tRes.data;
        setTrainees(visible);
        setScopedSchedules(
          userRole === 'trainer' && userId
            ? sRes.data.filter((s) => s.trainerId === userId)
            : userRole === 'trainee' && userId
              ? sRes.data.filter((s) => s.traineeId === userId)
              : sRes.data
        );
        setScopedLogs(
          userRole === 'trainer' && userId
            ? lRes.data.filter((l) => l.trainerId === userId)
            : userRole === 'trainee' && userId
              ? lRes.data.filter((l) => l.traineeId === userId)
              : lRes.data
        );
        setStudioTrainerCount(trRes.data.length);
        setStudioAuditCount(audRes.data.length);
        setFastApiOnline(health.online);
        const firstId = userRole === 'trainee' && userId ? userId : visible[0]?.id ?? '';
        setSelectedTraineeId(firstId);
        if (firstId && userRole !== 'trainee') {
          await loadTraineeWorkspace(firstId);
        } else if (firstId && userRole === 'trainee') {
          const [hist, wpRes] = await Promise.all([
            aiAnalysisService.listTraineeHistory(firstId),
            workoutPlanService.list(),
          ]);
          if (!active) return;
          setHistory(hist);
          setActiveAnalysis(hist[0] ?? null);
          setTraineePlan(wpRes.data.find((p) => p.assignedTraineeIds.includes(firstId)) ?? null);
        }
        if (active) setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load AI insights.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadTraineeWorkspace, userId, userRole]);

  const handleSelectTrainee = async (nextId: string) => {
    setSelectedTraineeId(nextId);
    try {
      await loadTraineeWorkspace(nextId);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Failed to load trainee AI history.');
    }
  };

  const handleRunAnalysis = async () => {
    const trainee = trainees.find((t) => t.id === selectedTraineeId);
    if (!trainee) return;
    setRunning(true);
    setAnalysisError(null);
    try {
      const [sRes, lRes, mlRes, mRes, gRes, fbRes] = await Promise.all([
        scheduleService.list(),
        workoutLogService.list(),
        mealLogService.list(trainee.id),
        measurementService.list(trainee.id),
        fitnessGoalService.list(trainee.id),
        feedbackService.list(),
      ]);

      const res = await aiAnalysisService.runAnalysis({
        trainee,
        periodDays,
        schedules: sRes.data.filter((s) => s.traineeId === trainee.id),
        workoutLogs: lRes.data.filter((l) => l.traineeId === trainee.id),
        mealLogs: mlRes.data.filter((m) => m.traineeId === trainee.id),
        measurements: mRes.data,
        goals: gRes.data,
        feedback: fbRes.data.filter((f) => f.traineeId === trainee.id),
      });

      setFastApiOnline(true);
      await loadTraineeWorkspace(trainee.id);
      setActiveAnalysis(res.analysis);
      notify.success(
        'Python AI analysis completed',
        `${res.suggestions.length} review suggestion(s) generated and saved to Firestore.`
      );
    } catch (err) {
      setFastApiOnline(false);
      const msg = err instanceof Error ? err.message : 'FastAPI analysis failed.';
      setAnalysisError(msg);
      notify.error(msg);
    } finally {
      setRunning(false);
    }
  };

  const openDecisionModal = (suggestion: AiReviewSuggestion, action: ReviewDecisionAction) => {
    setReviewTarget({ suggestion, action });
    setDecisionReason('');
    setUpdatedPlanNotes(traineePlan?.notes ?? '');
  };

  const handleConfirmDecision = async () => {
    if (!reviewTarget || decisionReason.trim().length < 5) {
      notify.error('Please enter a brief review reason (at least 5 characters).');
      return;
    }
    setSubmittingDecision(true);
    try {
      const res = await aiAnalysisService.decideSuggestion({
        suggestion: reviewTarget.suggestion,
        action: reviewTarget.action,
        reason: decisionReason.trim(),
        workoutPlanId: traineePlan?.id,
        updatedPlanNotes: reviewTarget.action === 'edit' ? updatedPlanNotes : undefined,
      });
      notify.success(
        'Review decision recorded',
        res.resultingPlanVersion
          ? `Workout plan updated to v${res.resultingPlanVersion} with immutable audit trail.`
          : 'Human-in-the-loop decision saved to Firestore.'
      );
      setReviewTarget(null);
      await loadTraineeWorkspace(selectedTraineeId);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to save review decision.');
    } finally {
      setSubmittingDecision(false);
    }
  };

  const pendingSuggestions = useMemo(
    () => suggestions.filter((s) => s.status === 'pending'),
    [suggestions]
  );

  if (loading) return <LoadingSkeleton variant="detail" />;
  if (error) return <ErrorState message={error} onRetry={() => void loadInitial()} />;

  if (userRole === 'trainee' && user) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="My AI Session Coach"
          subtitle="Live countdown to your next session, check-in window, warm-up/form/rest cues, excuse draft, and workout streak."
          badge={
            <StatusBadge
              label={
                fastApiOnline === true
                  ? 'FastAPI Engine Online'
                  : fastApiOnline === false
                    ? 'FastAPI Offline'
                    : 'Checking Engine'
              }
              tone={fastApiOnline ? 'success' : 'error'}
            />
          }
        />

        <RoleAiAssistantPanel
          role="trainee"
          actorUid={user.id}
          actorName={user.name}
          traineeId={user.id}
          traineeName={user.name}
          workoutSchedules={scopedSchedules}
          workoutLogs={scopedLogs}
          workoutPlan={traineePlan}
        />

        {history.length > 0 && (
          <Card title="My Past Progress Analyses">
            <div className="space-y-2">
              {history.slice(0, 5).map((run) => (
                <div
                  key={run.id}
                  className="rounded-lg border border-zinc-800 bg-zinc-950/50 px-3 py-2.5 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-zinc-100">{run.analysis_period.label}</span>
                    <span className="text-zinc-500">{formatDateTime(run.analyzedAt)}</span>
                  </div>
                  <p className="text-zinc-300">{run.trend_summary}</p>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
    );
  }

  const selectedTrainee = trainees.find((t) => t.id === selectedTraineeId);
  const assistantRole = userRole === 'admin' ? 'admin' : 'trainer';

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Progress Intelligence"
        subtitle="Python FastAPI adherence analytics, missing-data detection, and human-in-the-loop trainer review suggestions."
        badge={
          <StatusBadge
            label={
              fastApiOnline === true
                ? 'FastAPI Engine Online'
                : fastApiOnline === false
                  ? 'FastAPI Offline'
                  : 'Checking Engine'
            }
            tone={fastApiOnline ? 'success' : 'error'}
          />
        }
      />

      {user && (
        <RoleAiAssistantPanel
          role={assistantRole}
          actorUid={user.id}
          actorName={user.name}
          traineeId={assistantRole === 'trainer' ? selectedTrainee?.id : undefined}
          traineeName={assistantRole === 'trainer' ? selectedTrainee?.name : undefined}
          workoutSchedules={
            assistantRole === 'trainer' && selectedTrainee
              ? scopedSchedules.filter((s) => s.traineeId === selectedTrainee.id)
              : scopedSchedules
          }
          workoutLogs={
            assistantRole === 'trainer' && selectedTrainee
              ? scopedLogs.filter((l) => l.traineeId === selectedTrainee.id)
              : scopedLogs
          }
          workoutPlan={assistantRole === 'trainer' ? traineePlan : null}
          totalTrainees={trainees.length}
          activeTrainees={trainees.filter((t) => t.status === 'active').length}
          totalTrainers={studioTrainerCount}
          pendingReviewFlags={pendingSuggestions.length}
          auditLogCount={studioAuditCount}
        />
      )}

      {/* Toolbar */}
      <Card>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 lg:items-end">
          <Select
            label="Select Trainee"
            value={selectedTraineeId}
            onChange={(e) => void handleSelectTrainee(e.target.value)}
            options={
              trainees.length > 0
                ? trainees.map((t) => ({ value: t.id, label: t.name }))
                : [{ value: '', label: 'No trainees available' }]
            }
          />
          <Select
            label="Analysis Window"
            value={String(periodDays)}
            onChange={(e) => setPeriodDays(Number(e.target.value))}
            options={[
              { value: '14', label: 'Last 14 Days' },
              { value: '30', label: 'Last 30 Days' },
              { value: '60', label: 'Last 60 Days' },
            ]}
          />
          <div className="flex items-end">
            <Button
              className="w-full"
              leftIcon={<Play className="h-4 w-4" />}
              isLoading={running}
              disabled={!selectedTraineeId}
              onClick={() => void handleRunAnalysis()}
            >
              Run Python AI Analysis
            </Button>
          </div>
        </div>
      </Card>

      {analysisError && (
        <div
          role="alert"
          className="rounded-xl border border-amber-500/30 bg-amber-950/25 px-4 py-3 text-xs text-amber-200"
        >
          {analysisError}
        </div>
      )}

      {!activeAnalysis ? (
        <EmptyState
          title="No AI analysis run saved for this trainee yet"
          description="Click Run Python AI Analysis to execute the Pandas / NumPy / FastAPI analytics engine against live Cloud Firestore records."
          icon={<Brain className="h-6 w-6" />}
          action={
            selectedTraineeId ? (
              <Button leftIcon={<Play className="h-4 w-4" />} onClick={() => void handleRunAnalysis()}>
                Run First Analysis
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* KPI Summary */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              title="Workout Adherence"
              value={
                activeAnalysis.adherence_metrics.adherence_percentage !== null
                  ? `${activeAnalysis.adherence_metrics.adherence_percentage}%`
                  : 'N/A'
              }
              subtitle={`${activeAnalysis.adherence_metrics.completed_workouts} of ${activeAnalysis.adherence_metrics.eligible_planned_workouts} eligible sessions`}
              icon={<ClipboardCheck className="h-5 w-5" />}
              tone="indigo"
              trend={
                activeAnalysis.adherence_delta !== null
                  ? {
                      value: `${activeAnalysis.adherence_delta >= 0 ? '+' : ''}${activeAnalysis.adherence_delta}% vs prior window`,
                      direction:
                        activeAnalysis.adherence_delta > 0
                          ? 'up'
                          : activeAnalysis.adherence_delta < 0
                            ? 'down'
                            : 'neutral',
                    }
                  : undefined
              }
            />
            <StatCard
              title="Meal Adherence"
              value={
                activeAnalysis.mealAdherence.mealAdherencePct !== null
                  ? `${activeAnalysis.mealAdherence.mealAdherencePct}%`
                  : 'No logs'
              }
              subtitle={`${activeAnalysis.mealAdherence.completedMeals} completed / ${activeAnalysis.mealAdherence.totalLoggedMeals} logged meals`}
              icon={<Utensils className="h-5 w-5" />}
              tone="success"
            />
            <StatCard
              title="Data Sufficiency"
              value={activeAnalysis.data_sufficiency}
              subtitle={`Unreported sessions: ${activeAnalysis.adherence_metrics.unreported_workouts}`}
              icon={<Database className="h-5 w-5" />}
              tone={getSufficiencyTone(activeAnalysis.data_sufficiency)}
            />
            <StatCard
              title="Pending Review Flags"
              value={pendingSuggestions.length}
              subtitle={`${suggestions.length} total flags in Firestore`}
              icon={<AlertTriangle className="h-5 w-5" />}
              tone={pendingSuggestions.length > 0 ? 'warning' : 'success'}
            />
          </div>

          {/* Grounded Narrative & Data Quality */}
          <Card
            title="Grounded AI Progress Summary"
            description={`Analyzed ${formatDateTime(activeAnalysis.analyzedAt)} • Window: ${activeAnalysis.analysis_period.label}`}
            action={
              <div className="flex flex-wrap items-center gap-2">
                {activeAnalysis.generative_ai_output && (
                  <StatusBadge
                    label={
                      activeAnalysis.generative_ai_output.provider === 'gemini'
                        ? `Gemini${activeAnalysis.generative_ai_output.model ? ` (${activeAnalysis.generative_ai_output.model})` : ''}`
                        : `Fallback (${activeAnalysis.generative_ai_output.fallback_reason ?? 'offline'})`
                    }
                    tone={
                      activeAnalysis.generative_ai_output.provider === 'gemini'
                        ? 'indigo'
                        : 'neutral'
                    }
                  />
                )}
                <StatusBadge
                  label={`Sufficiency: ${activeAnalysis.data_sufficiency}`}
                  tone={getSufficiencyTone(activeAnalysis.data_sufficiency)}
                />
              </div>
            }
          >
            <div className="space-y-4">
              <div className="rounded-xl border border-red-500/25 bg-red-950/20 p-4 text-sm text-zinc-100 leading-relaxed">
                {activeAnalysis.trend_summary}
              </div>

              {activeAnalysis.generative_ai_output && (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {activeAnalysis.generative_ai_output.main_findings.length > 0 && (
                    <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-2">
                      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                        <Sparkles className="h-3.5 w-3.5 text-red-400" />
                        Key Findings
                      </p>
                      <ul className="space-y-1 text-xs text-zinc-300">
                        {activeAnalysis.generative_ai_output.main_findings.map((item) => (
                          <li key={item}>• {item}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Progress Explanation
                    </p>
                    <p className="text-xs text-zinc-300 leading-relaxed">
                      {activeAnalysis.generative_ai_output.progress_explanation}
                    </p>
                  </div>

                  {activeAnalysis.generative_ai_output.potential_issues.length > 0 && (
                    <div className="rounded-xl border border-amber-500/25 bg-amber-950/15 p-4 space-y-2">
                      <p className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                        Potential Issues
                      </p>
                      <ul className="space-y-1 text-xs text-zinc-200">
                        {activeAnalysis.generative_ai_output.potential_issues.map((item) => (
                          <li key={item}>• {item}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {activeAnalysis.generative_ai_output.follow_up_suggestions.length > 0 && (
                    <div className="rounded-xl border border-emerald-500/25 bg-emerald-950/15 p-4 space-y-2">
                      <p className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                        Trainer-Reviewed Suggestions
                      </p>
                      <ul className="space-y-1 text-xs text-zinc-200">
                        {activeAnalysis.generative_ai_output.follow_up_suggestions.map((item) => (
                          <li key={item}>• {item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {activeAnalysis.missing_data_indicators.data_quality_notes.length > 0 && (
                <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Data Quality &amp; Missing-Record Notes
                  </p>
                  <ul className="space-y-1 text-xs text-zinc-300">
                    {activeAnalysis.missing_data_indicators.data_quality_notes.map((note) => (
                      <li key={note}>• {note}</li>
                    ))}
                  </ul>
                </div>
              )}

              {activeAnalysis.generative_ai_output?.disclaimer && (
                <p className="text-[11px] text-zinc-500">
                  {activeAnalysis.generative_ai_output.disclaimer}
                </p>
              )}
            </div>
          </Card>

          {/* Charts + Goal Evaluations */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card
              title="Weekly Workout Adherence Trend"
              description="Calculated across previous and current analysis windows"
            >
              {activeAnalysis.historical_trend_data.length === 0 ? (
                <EmptyState
                  title="No weekly buckets yet"
                  description="Schedule and log workouts to build weekly adherence trends."
                  icon={<Activity className="h-5 w-5" />}
                />
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={activeAnalysis.historical_trend_data}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                      <XAxis dataKey="label" stroke="#71717a" fontSize={11} />
                      <YAxis domain={[0, 100]} stroke="#71717a" fontSize={11} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#09090b',
                          borderColor: '#27272a',
                          color: '#f4f4f5',
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="adherence"
                        name="Adherence %"
                        stroke="#ef4444"
                        fill="#ef4444"
                        fillOpacity={0.18}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card
              title="Body Measurement & Goal Trends"
              description="Linear weekly rate & goal alignment computed by Python analytics"
            >
              <div className="space-y-3">
                {Object.entries(activeAnalysis.progress_trends.measurement_trends).length === 0 ? (
                  <p className="text-xs text-zinc-400">No valid measurement series in range.</p>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {Object.entries(activeAnalysis.progress_trends.measurement_trends).map(
                      ([type, trend]) => (
                        <div
                          key={type}
                          className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-zinc-200">{type}</span>
                            <span className="text-red-400 font-semibold tabular-nums">
                              {trend.latest_value} {trend.unit}
                            </span>
                          </div>
                          <p className="text-zinc-400">
                            Change: {trend.total_change > 0 ? `+${trend.total_change}` : trend.total_change}{' '}
                            {trend.unit}
                            {trend.weekly_rate !== null
                              ? ` (${trend.weekly_rate > 0 ? '+' : ''}${trend.weekly_rate} ${trend.unit}/wk)`
                              : ''}
                          </p>
                        </div>
                      )
                    )}
                  </div>
                )}

                {activeAnalysis.progress_trends.goal_evaluations.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-zinc-800">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      Goal Alignment
                    </p>
                    {activeAnalysis.progress_trends.goal_evaluations.map((g, idx) => (
                      <div
                        key={g.goal_id ?? `${g.title}-${idx}`}
                        className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-xs"
                      >
                        <div>
                          <p className="font-medium text-zinc-100">{g.title}</p>
                          <p className="text-zinc-400">
                            Current {g.current_value ?? '—'} {g.unit} → Target {g.target_value ?? '—'}{' '}
                            {g.unit}
                          </p>
                        </div>
                        <StatusBadge
                          label={`${g.trend_status}${g.progress_percentage !== null ? ` (${g.progress_percentage}%)` : ''}`}
                          tone={
                            g.trend_status === 'DIVERGING' || g.trend_status === 'STALLED'
                              ? 'warning'
                              : 'success'
                          }
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </Card>
          </div>

          {/* Human-in-the-Loop Review Suggestions */}
          <Card
            title="Explainable Review Alerts & Suggestions"
            description="AI recommendations never automatically alter approved plans — final decisions stay with authorized coaching staff."
            action={<Sparkles className="h-4 w-4 text-red-400" />}
          >
            {suggestions.length === 0 ? (
              <EmptyState
                title="No review flags raised"
                description="All monitored adherence, participation, and measurement signals look healthy."
                icon={<CheckCircle2 className="h-6 w-6" />}
              />
            ) : (
              <div className="space-y-4">
                {suggestions.map((sug) => (
                  <div
                    key={sug.id}
                    className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge label={sug.priority} tone={getPriorityTone(sug.priority)} />
                        <StatusBadge
                          label={sug.category.replace(/_/g, ' ')}
                          tone="indigo"
                          dot={false}
                        />
                        <StatusBadge
                          label={sug.status.toUpperCase()}
                          tone={getSuggestionStatusTone(sug.status)}
                        />
                      </div>
                      <span className="text-[11px] font-mono text-zinc-500">
                        Rule: {sug.ruleTriggered}
                      </span>
                    </div>

                    <p className="text-sm text-zinc-100">{sug.explanation}</p>

                    {sug.supportingObservations.length > 0 && (
                      <ul className="space-y-1 text-xs text-zinc-400">
                        {sug.supportingObservations.map((obs) => (
                          <li key={obs}>• {obs}</li>
                        ))}
                      </ul>
                    )}

                    <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-3 text-xs text-zinc-200">
                      <span className="font-semibold text-red-300">Suggested Action: </span>
                      {sug.suggestedAction}
                    </div>

                    {sug.status === 'pending' ? (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Button
                          size="sm"
                          leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                          onClick={() => openDecisionModal(sug, 'accept')}
                        >
                          Accept &amp; Log Note
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openDecisionModal(sug, 'edit')}
                        >
                          Edit Plan Note
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          leftIcon={<XCircle className="h-3.5 w-3.5" />}
                          onClick={() => openDecisionModal(sug, 'reject')}
                        >
                          Dismiss
                        </Button>
                      </div>
                    ) : (
                      <div className="text-xs text-zinc-400 border-t border-zinc-800 pt-2">
                        Reviewed by <strong className="text-zinc-200">{sug.reviewedBy ?? 'Staff'}</strong>
                        {sug.decisionReason ? ` — "${sug.decisionReason}"` : ''}
                        {sug.resultingPlanVersion ? ` (Plan v${sug.resultingPlanVersion})` : ''}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Past Analysis Runs & Review Audit Trail */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card title="Saved Analysis Runs (Firestore)">
              {history.length === 0 ? (
                <p className="text-xs text-zinc-400">No historical runs recorded.</p>
              ) : (
                <div className="space-y-2">
                  {history.slice(0, 6).map((run) => (
                    <button
                      key={run.id}
                      type="button"
                      onClick={() => setActiveAnalysis(run)}
                      className={`w-full text-left rounded-lg border px-3 py-2.5 text-xs transition-colors cursor-pointer ${
                        activeAnalysis.id === run.id
                          ? 'border-red-500/50 bg-red-950/20 text-zinc-100'
                          : 'border-zinc-800 bg-zinc-950/50 text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">{run.analysis_period.label}</span>
                        <span className="text-zinc-400">{formatDateTime(run.analyzedAt)}</span>
                      </div>
                      <p className="mt-1 text-zinc-400 truncate">{run.trend_summary}</p>
                    </button>
                  ))}
                </div>
              )}
            </Card>

            <Card
              title="Human-in-the-Loop Decision Log"
              action={<ShieldCheck className="h-4 w-4 text-zinc-500" />}
            >
              {actionsHistory.length === 0 ? (
                <p className="text-xs text-zinc-400">
                  No trainer review actions recorded for this trainee yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {actionsHistory.slice(0, 6).map((act) => (
                    <div
                      key={act.id}
                      className="rounded-lg border border-zinc-800 bg-zinc-950/50 px-3 py-2.5 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-zinc-100">
                          {act.actorName} ({act.action.toUpperCase()})
                        </span>
                        <span className="text-zinc-500">{formatDateTime(act.createdAt)}</span>
                      </div>
                      <p className="text-zinc-300">{act.reason}</p>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </>
      )}

      {/* Human-in-the-Loop Decision Modal */}
      <Modal
        isOpen={Boolean(reviewTarget)}
        onClose={() => setReviewTarget(null)}
        title={
          reviewTarget?.action === 'accept'
            ? 'Accept AI Review Suggestion'
            : reviewTarget?.action === 'edit'
              ? 'Edit Plan Notes From AI Review'
              : 'Dismiss AI Review Suggestion'
        }
        description="Your decision and rationale are recorded in Firestore reviewActions and auditLogs."
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setReviewTarget(null)}>
              Cancel
            </Button>
            <Button isLoading={submittingDecision} onClick={() => void handleConfirmDecision()}>
              Confirm Decision
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {reviewTarget && (
            <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-xs text-zinc-300">
              {reviewTarget.suggestion.suggestedAction}
            </div>
          )}
          <Textarea
            label="Trainer / Reviewer Decision Reason"
            required
            rows={3}
            placeholder="Explain why you are accepting, modifying, or dismissing this AI suggestion..."
            value={decisionReason}
            onChange={(e) => setDecisionReason(e.target.value)}
          />
          {reviewTarget?.action === 'edit' && traineePlan && (
            <Textarea
              label={`Updated Plan Notes (${traineePlan.name})`}
              rows={3}
              value={updatedPlanNotes}
              onChange={(e) => setUpdatedPlanNotes(e.target.value)}
            />
          )}
        </div>
      </Modal>
    </div>
  );
}

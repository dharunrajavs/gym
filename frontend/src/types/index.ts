export type UserRole = 'admin' | 'trainer' | 'trainee' | 'nutrition_professional';

export type AccountStatus = 'active' | 'inactive';

export type Gender = 'male' | 'female' | 'other' | 'prefer_not_to_say';

export type FitnessGoalType =
  | 'fat_loss'
  | 'muscle_gain'
  | 'strength'
  | 'endurance'
  | 'flexibility'
  | 'general_fitness';

export type ApprovalStatus = 'draft' | 'pending_review' | 'approved' | 'revision_requested';

export type MealCategory =
  | 'breakfast'
  | 'morning_snack'
  | 'lunch'
  | 'evening_snack'
  | 'dinner';

export type SessionStatus = 'scheduled' | 'in_progress' | 'completed' | 'missed' | 'excused';

export type WorkoutLogStatus = 'completed' | 'missed' | 'excused' | 'unreported';

export type ReviewStatus = 'pending' | 'in_review' | 'resolved' | 'follow_up_scheduled';

export interface UserPreferences {
  emailNotifications: boolean;
  workoutReminders: boolean;
  followUpAlerts: boolean;
  measurementReminders: boolean;
  compactSidebar: boolean;
  unitSystem: 'metric';
}

export interface User {
  id: string;
  uid?: string;
  userId?: string;
  name: string;
  email: string;
  role: UserRole;
  avatarUrl?: string;
  phone?: string;
  status: AccountStatus;
  createdAt: string;
  updatedAt?: string;
  createdBy?: string;
  updatedBy?: string;
  preferences?: UserPreferences;
}

export interface Administrator extends User {
  role: 'admin';
  department: string;
  permissionsLevel: 'super_admin' | 'operations_admin';
}

export interface Trainer extends User {
  role: 'trainer';
  specialization: string;
  certifications: string[];
  yearsExperience: number;
  maxTrainees: number;
  bio?: string;
}

export interface NutritionProfessional extends User {
  role: 'nutrition_professional';
  credentials: string;
  specialization?: string;
}

export interface FitnessGoal {
  id: string;
  traineeId: string;
  trainerId?: string;
  type: FitnessGoalType;
  title: string;
  targetWeightKg?: number;
  targetBodyFatPct?: number;
  weeklyWorkoutTarget: number;
  targetDate: string;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
  createdBy?: string;
  updatedBy?: string;
}

export interface Trainee extends User {
  role: 'trainee';
  dateOfBirth: string;
  gender: Gender;
  heightCm: number;
  initialWeightKg: number;
  currentWeightKg: number;
  targetWeightKg?: number;
  fitnessGoal: FitnessGoalType;
  goalSummary?: string;
  assignedTrainerId: string;
  trainerId?: string;
  assignedTrainerName?: string;
  startDate: string;
  currentWorkoutPlanId?: string;
  currentNutritionPlanId?: string;
}

export interface Exercise {
  id: string;
  name: string;
  muscleGroup: string;
  sets: number;
  reps: string;
  restSeconds: number;
  notes?: string;
}

export interface WorkoutPlanVersion {
  id?: string;
  planId?: string;
  version: number;
  updatedAt: string;
  updatedBy: string;
  changeSummary: string;
}

export interface WorkoutPlan {
  id: string;
  name: string;
  description: string;
  fitnessGoal: FitnessGoalType;
  durationWeeks: number;
  startDate: string;
  endDate: string;
  exercises: Exercise[];
  notes?: string;
  approvalStatus: ApprovalStatus;
  approvedBy?: string;
  approvedAt?: string;
  createdBy: string;
  createdById?: string;
  assignedTraineeIds: string[];
  version: number;
  versionHistory: WorkoutPlanVersion[];
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface Meal {
  id: string;
  category: MealCategory;
  title: string;
  timeSlot: string;
  calories: number;
  proteinGrams: number;
  carbsGrams: number;
  fatsGrams: number;
  items: string[];
  notes?: string;
}

export interface NutritionPlan {
  id: string;
  name: string;
  description: string;
  fitnessGoal: FitnessGoalType;
  dailyCalorieTarget: number;
  macroSplit: {
    proteinPct: number;
    carbsPct: number;
    fatsPct: number;
  };
  meals: Meal[];
  nutritionNotes?: string;
  approvalStatus: ApprovalStatus;
  approvedByProfessional?: string;
  professionalCredentials?: string;
  approvedAt?: string;
  assignedTraineeIds: string[];
  createdBy: string;
  createdById?: string;
  createdAt?: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface MealLog {
  id: string;
  traineeId: string;
  traineeName: string;
  nutritionPlanId?: string;
  mealDate: string; // YYYY-MM-DD
  category: MealCategory;
  mealTitle: string;
  completed: boolean;
  caloriesActual?: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
  updatedBy?: string;
}

export interface WorkoutSchedule {
  id: string;
  traineeId: string;
  traineeEmail?: string;
  traineeName: string;
  trainerId: string;
  trainerName: string;
  workoutPlanId: string;
  workoutPlanName: string;
  sessionTitle: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  startAtMs?: number;
  endAtMs?: number;
  timeZone?: string;
  location?: string;
  status: SessionStatus;
  notes?: string;
  statusUpdatedAt?: string;
  statusUpdatedBy?: string;
  statusTransitionReason?: string;
  startedAt?: string;
  completedAt?: string;
  excusedAt?: string;
  missedAt?: string;
  createdAt?: string;
  updatedAt?: string;
  createdBy?: string;
  updatedBy?: string;
}

export interface LoggedExerciseDetail {
  exerciseName: string;
  plannedSets: number;
  completedSets: number;
  plannedReps: string;
  actualReps: string;
  weightKg?: number;
}

export interface WorkoutLog {
  id: string;
  scheduleId?: string;
  traineeId: string;
  traineeName: string;
  trainerId: string;
  workoutDate: string; // YYYY-MM-DD
  workoutPlanId: string;
  workoutPlanName: string;
  scheduledExercises: string[];
  actualDetails: LoggedExerciseDetail[];
  durationMinutes: number;
  perceivedExertion?: number; // 1-10
  status: WorkoutLogStatus;
  traineeNotes?: string;
  trainerNotes?: string;
  createdAt?: string;
  updatedAt: string;
  createdBy?: string;
  updatedBy?: string;
}

export interface BodyMeasurement {
  id: string;
  traineeId: string;
  traineeName: string;
  recordedById: string;
  recordedByName: string;
  measurementDate: string; // YYYY-MM-DD
  heightCm: number;
  weightKg: number;
  bmi: number;
  waistCm: number;
  chestCm: number;
  hipCm: number;
  bodyFatPct?: number;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
  createdBy?: string;
  updatedBy?: string;
}

export interface FollowUpRecord {
  id: string;
  feedbackId: string;
  actionTaken: string;
  performedBy: string;
  performedByRole: UserRole;
  recordedAt: string;
  nextFollowUpDate?: string;
}

export interface ProgressFeedback {
  id: string;
  traineeId: string;
  traineeName: string;
  trainerId: string;
  trainerName: string;
  submittedAt: string;
  followUpDate: string;
  traineeFeedback: string;
  trainerComments: string;
  reviewStatus: ReviewStatus;
  notes?: string;
  energyRating?: number; // 1-5
  adherenceRating?: number; // 1-5
  followUpHistory: FollowUpRecord[];
  createdAt?: string;
  updatedAt?: string;
  createdBy?: string;
  updatedBy?: string;
}

export interface Notification {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'alert';
  isRead: boolean;
  createdAt: string;
  link?: string;
}

export interface AuditLog {
  id: string;
  action: string;
  actorUid: string;
  actorRole: string;
  targetCollection: string;
  targetId: string;
  summary: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface AuthSession {
  user: User;
  token: string;
  isDemoMode: boolean;
}

export interface ApiResult<T> {
  data: T;
  isSampleData: boolean;
  source: 'mock' | 'firebase' | 'api';
  message?: string;
}

export interface ActivityFeedItem {
  id: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  target: string;
  timestamp: string;
  category: 'workout' | 'measurement' | 'plan' | 'feedback' | 'registration';
}
export type ReviewFlagCategory =
  | 'declining_adherence'
  | 'stalled_participation'
  | 'missing_data'
  | 'goal_progress_review';

export type ReviewDecisionAction = 'accept' | 'edit' | 'reject';

export type ReviewQueueItemStatus = 'pending' | 'accepted' | 'edited' | 'rejected';

export interface ReviewFlag {
  id: string;
  traineeId: string;
  traineeName: string;
  trainerId: string;
  category: ReviewFlagCategory;
  periodLabel: string;
  adherencePct?: number;
  adherenceDenominatorLabel?: string;
  supportingObservations: string[];
  reason: string;
  dataQualityNote: string;
  suggestedReviewOption: string;
  status: ReviewQueueItemStatus;
  createdAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  decision?: ReviewDecisionAction;
  decisionReason?: string;
  resultingPlanVersion?: number;
}

export interface ProgressAnalysisRequest {
  traineeId: string;
  periodStart: string;
  periodEnd: string;
  approvedPlanId: string;
  workoutSchedules: WorkoutSchedule[];
  workoutLogs: WorkoutLog[];
  measurements: BodyMeasurement[];
}

export interface ProgressAnalysisResponse {
  traineeId: string;
  periodLabel: string;
  adherencePct: number;
  completedSessions: number;
  eligibleSessions: number;
  unreportedSessions: number;
  trendSummary: string;
  dataQualityNote: string;
  flags: ReviewFlag[];
}

export interface FastApiWeeklyPoint {
  label: string;
  week_start: string;
  week_end: string;
  adherence: number;
  completed: number;
  eligible: number;
  missed: number;
  unreported: number;
}

export interface FastApiMeasurementTrend {
  count: number;
  unit: string;
  first_date: string;
  first_value: number;
  latest_date: string;
  latest_value: number;
  total_change: number;
  weekly_rate: number | null;
  observations: Array<{ date: string; value: number }>;
}

export interface FastApiGoalEvaluation {
  goal_id?: string;
  title?: string;
  category: string;
  starting_value?: number | null;
  target_value?: number | null;
  current_value?: number | null;
  unit: string;
  progress_percentage: number | null;
  trend_status: 'ON_TRACK' | 'DIVERGING' | 'STALLED' | 'ACHIEVED';
}

export interface FastApiReviewFlag {
  trainee_id: string;
  category: string;
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  period_label: string;
  supporting_metrics: Record<string, unknown>;
  supporting_observations: string[];
  rule_triggered: string;
  explanation: string;
  data_sufficiency: 'SUFFICIENT' | 'PARTIAL' | 'INSUFFICIENT';
  suggested_action: string;
}

export interface FastApiProgressResponse {
  trainee_id: string;
  analysis_period: {
    start: string;
    end: string;
    label: string;
  };
  adherence_metrics: {
    window_start: string;
    window_end: string;
    eligible_planned_workouts: number;
    completed_workouts: number;
    confirmed_missed_workouts: number;
    excused_workouts: number;
    unreported_workouts: number;
    adherence_percentage: number | null;
    average_completed_duration_min: number | null;
  };
  previous_period_metrics: {
    eligible_planned_workouts: number;
    completed_workouts: number;
    adherence_percentage: number | null;
  };
  adherence_delta: number | null;
  historical_trend_data: FastApiWeeklyPoint[];
  progress_trends: {
    measurement_trends: Record<string, FastApiMeasurementTrend>;
    goal_evaluations: FastApiGoalEvaluation[];
    divergent_goals?: FastApiGoalEvaluation[];
  };
  missing_data_indicators: {
    missing_measurements: boolean;
    missing_progress_updates: boolean;
    unreported_workouts: number;
    data_quality_notes: string[];
  };
  data_sufficiency: 'SUFFICIENT' | 'PARTIAL' | 'INSUFFICIENT';
  trend_summary: string;
  review_flags: FastApiReviewFlag[];
  suggested_trainer_actions: string[];
  generative_ai_output?: GenerativeAiOutput;
}

export interface GenerativeAiOutput {
  overall_summary: string;
  main_findings: string[];
  progress_explanation: string;
  potential_issues: string[];
  follow_up_suggestions: string[];
  data_limitations: string[];
  provider: 'gemini' | 'deterministic_fallback';
  model: string | null;
  fallback_reason: string | null;
  disclaimer: string;
}

export interface MealAdherenceSummary {
  totalLoggedMeals: number;
  completedMeals: number;
  skippedMeals: number;
  mealAdherencePct: number | null;
  avgLoggedCalories: number | null;
}

export interface AiAnalysisRecord extends FastApiProgressResponse {
  id: string;
  traineeId: string;
  traineeName: string;
  trainerId: string;
  analyzedAt: string;
  analyzedByUid: string;
  userId?: string;
  assistantRole?: AiAssistantRole;
  mealAdherence: MealAdherenceSummary;
  source: 'fastapi' | 'cloud-function' | 'mock';
}

export type AiAssistantRole = 'admin' | 'trainer' | 'trainee';

export interface RoleAiAssistantAlert {
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  category: string;
  title: string;
  detail: string;
  readOnlyNotice?: string;
}

export interface RoleAiAssistantDraft {
  id: string;
  kind: 'follow_up' | 'progression_note' | 'excuse_note' | 'admin_summary';
  title: string;
  body: string;
  timeRange12h?: string;
}

export interface RoleAiAssistantCues {
  sessionTitle: string;
  timeRange12h: string;
  warmUp: string[];
  formCues: string[];
  restPacing: string;
  coolDown: string[];
}

export interface RoleAiAssistantCountdown {
  scheduleId: string;
  sessionTitle: string;
  date: string;
  timeRange12h: string;
  phase: 'early_wait' | 'check_in_open' | 'in_progress' | 'ended_missed' | 'completed' | 'excused';
  statusLabel: string;
  secondsToStart: number | null;
  secondsToWindowOpen: number | null;
  secondsToEnd: number | null;
  summary: string;
}

export interface RoleAiAssistantStreak {
  currentStreak: number;
  completedLast30Days: number;
  missedLast30Days: number;
  excusedLast30Days: number;
  completionRatePct: number | null;
}

export interface RoleAiAssistantRequest {
  role: AiAssistantRole;
  actorUid: string;
  actorName: string;
  traineeId?: string;
  traineeName?: string;
  periodDays?: number;
  referenceNowIso?: string;
  timeZone?: string;
  earlyGraceMinutes?: number;
  totalTrainees?: number;
  activeTrainees?: number;
  totalTrainers?: number;
  pendingReviewFlags?: number;
  auditLogCount?: number;
  workoutSchedules?: WorkoutSchedule[];
  workoutLogs?: WorkoutLog[];
  workoutPlan?: WorkoutPlan | null;
  measurements?: BodyMeasurement[];
  goals?: FitnessGoal[];
  feedback?: ProgressFeedback[];
}

export interface RoleAiAssistantResponse {
  role: AiAssistantRole;
  headline: string;
  summary: string;
  highlights: string[];
  alerts: RoleAiAssistantAlert[];
  drafts: RoleAiAssistantDraft[];
  cues?: RoleAiAssistantCues | null;
  countdown?: RoleAiAssistantCountdown | null;
  streak?: RoleAiAssistantStreak | null;
  gymWideStats?: {
    totalTrainees: number;
    activeTrainees: number;
    totalTrainers: number;
    completedLogs: number;
    missedLogs: number;
    excusedLogs: number;
    unreportedLogs: number;
    completionRatePct: number | null;
    pendingReviewFlags: number;
    auditLogCount: number;
  } | null;
  readOnlyStatusNotice?: string;
  dataSufficiency: 'SUFFICIENT' | 'PARTIAL' | 'INSUFFICIENT';
  generatedAt: string;
  source: 'fastapi' | 'cloud-function' | 'mock';
}

export interface AiAlertRecord {
  id: string;
  analysisId: string;
  traineeId: string;
  traineeName: string;
  trainerId: string;
  category: string;
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  periodLabel: string;
  explanation: string;
  ruleTriggered: string;
  supportingObservations: string[];
  status: 'open' | 'resolved';
  createdAt: string;
  resolvedAt?: string;
}

export interface AiReviewSuggestion {
  id: string;
  analysisId: string;
  alertId?: string;
  traineeId: string;
  traineeName: string;
  trainerId: string;
  category: string;
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  periodLabel: string;
  ruleTriggered: string;
  explanation: string;
  supportingObservations: string[];
  dataSufficiency: 'SUFFICIENT' | 'PARTIAL' | 'INSUFFICIENT';
  suggestedAction: string;
  status: 'pending' | 'accepted' | 'edited' | 'rejected';
  decision?: ReviewDecisionAction;
  decisionReason?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  resultingPlanVersion?: number;
  createdAt: string;
}

export interface AiReviewActionRecord {
  id: string;
  suggestionId: string;
  analysisId: string;
  traineeId: string;
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  action: ReviewDecisionAction;
  reason: string;
  planId?: string;
  resultingPlanVersion?: number;
  createdAt: string;
}
import {
  Activity,
  ClipboardList,
  Dumbbell,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Avatar,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  SampleDataBanner,
  StatCard,
  StatusBadge,
  getStatusTone,
} from '../../components/ui';
import {
  analyticsService,
  feedbackService,
  traineeService,
  trainerService,
  workoutPlanService,
} from '../../services/apiService';
import type {
  ActivityFeedItem,
  ProgressFeedback,
  Trainee,
  Trainer,
  WorkoutPlan,
} from '../../types';
import { FITNESS_GOAL_LABELS, formatDate, formatDateTime } from '../../utils/formatters';

export function AdminDashboard() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSample, setIsSample] = useState(true);

  const [trainees, setTrainees] = useState<Trainee[]>([]);
  const [trainers, setTrainers] = useState<Trainer[]>([]);
  const [plans, setPlans] = useState<WorkoutPlan[]>([]);
  const [feedback, setFeedback] = useState<ProgressFeedback[]>([]);
  const [activityFeed, setActivityFeed] = useState<ActivityFeedItem[]>([]);
  const [traineeGrowth, setTraineeGrowth] = useState<
    Array<{ month: string; totalTrainees: number; activeTrainees: number; newRegistrations: number }>
  >([]);
  const [weeklyCompletion, setWeeklyCompletion] = useState<
    Array<{ week: string; completed: number; missed: number; excused: number }>
  >([]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tRes, trRes, wpRes, fbRes, ovRes] = await Promise.all([
        traineeService.list(),
        trainerService.list(),
        workoutPlanService.list(),
        feedbackService.list(),
        analyticsService.getDashboardOverview(),
      ]);
      setTrainees(tRes.data);
      setTrainers(trRes.data);
      setPlans(wpRes.data);
      setFeedback(fbRes.data);
      setActivityFeed(ovRes.data.activityFeed);
      setTraineeGrowth(ovRes.data.traineeGrowth);
      setWeeklyCompletion(ovRes.data.weeklyCompletion);
      setIsSample(tRes.isSampleData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      traineeService.list(),
      trainerService.list(),
      workoutPlanService.list(),
      feedbackService.list(),
      analyticsService.getDashboardOverview(),
    ])
      .then(([tRes, trRes, wpRes, fbRes, ovRes]) => {
        if (!active) return;
        setTrainees(tRes.data);
        setTrainers(trRes.data);
        setPlans(wpRes.data);
        setFeedback(fbRes.data);
        setActivityFeed(ovRes.data.activityFeed);
        setTraineeGrowth(ovRes.data.traineeGrowth);
        setWeeklyCompletion(ovRes.data.weeklyCompletion);
        setIsSample(tRes.isSampleData);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load dashboard overview.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <LoadingSkeleton variant="cards" />
        <LoadingSkeleton variant="table" rows={5} />
      </div>
    );
  }

  if (error) {
    return <ErrorState message={error} onRetry={() => void loadData()} />;
  }

  const activeTrainees = trainees.filter((t) => t.status === 'active').length;
  const inactiveTrainees = trainees.filter((t) => t.status === 'inactive').length;
  const activePlans = plans.filter((p) => p.isActive && p.approvalStatus === 'approved').length;
  const pendingFeedbackReviews = feedback.filter(
    (f) => f.reviewStatus === 'pending' || f.reviewStatus === 'in_review'
  ).length;
  const pendingPlanReviews = plans.filter((p) => p.approvalStatus === 'pending_review').length;
  const totalPendingReviews = pendingFeedbackReviews + pendingPlanReviews;

  const recentRegistrations = [...trainees]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 5);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Studio Overview"
        subtitle="Organization-wide trainee roster, coaching capacity, plan approvals, and adherence trends."
        actions={
          <div className="flex items-center gap-2">
            <Link to="/trainers">
              <Button variant="outline" size="sm">
                Manage Trainers
              </Button>
            </Link>
            <Link to="/trainees">
              <Button size="sm" leftIcon={<UserPlus className="h-4 w-4" />}>
                Trainee Directory
              </Button>
            </Link>
          </div>
        }
      />

      {isSample && <SampleDataBanner />}

      {/* KPI Metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard
          title="Total Trainees"
          value={trainees.length}
          subtitle="Registered members"
          icon={<Users className="h-5 w-5" />}
          tone="indigo"
        />
        <StatCard
          title="Total Trainers"
          value={trainers.length}
          subtitle={`${trainers.filter((t) => t.status === 'active').length} active coaches`}
          icon={<UserCheck className="h-5 w-5" />}
          tone="slate"
        />
        <StatCard
          title="Active Trainees"
          value={activeTrainees}
          subtitle="Currently enrolled"
          icon={<Activity className="h-5 w-5" />}
          tone="success"
        />
        <StatCard
          title="Inactive Trainees"
          value={inactiveTrainees}
          subtitle="Paused / archived"
          icon={<UserMinus className="h-5 w-5" />}
          tone="error"
        />
        <StatCard
          title="Active Workout Plans"
          value={activePlans}
          subtitle={`${plans.length} total templates`}
          icon={<Dumbbell className="h-5 w-5" />}
          tone="indigo"
        />
        <StatCard
          title="Pending Reviews"
          value={totalPendingReviews}
          subtitle={`${pendingPlanReviews} plans • ${pendingFeedbackReviews} follow-ups`}
          icon={<ClipboardList className="h-5 w-5" />}
          tone="warning"
        />
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card
          title={isSample ? 'Trainee Growth (Sample Trend)' : 'Trainee Growth'}
          description="Monthly total vs active trainee roster progression"
        >
          {traineeGrowth.length === 0 ? (
            <EmptyState
              title="No growth data yet"
              description="Monthly roster trends populate as trainee accounts are recorded in Firestore."
            />
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={traineeGrowth} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                  <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#a1a1aa' }} />
                  <YAxis tick={{ fontSize: 12, fill: '#a1a1aa' }} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#18181b',
                      borderRadius: '0.75rem',
                      borderColor: '#27272a',
                      color: '#fafafa',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', color: '#a1a1aa' }} />
                  <Area
                    type="monotone"
                    dataKey="totalTrainees"
                    name="Total Trainees"
                    stroke="#ef4444"
                    fill="#7f1d1d"
                    fillOpacity={0.35}
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="activeTrainees"
                    name="Active Trainees"
                    stroke="#10b981"
                    fill="#064e3b"
                    fillOpacity={0.35}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card
          title={isSample ? 'Workout Completion Statistics (Sample)' : 'Workout Completion Statistics'}
          description="Weekly completed, missed, and excused session breakdown"
        >
          {weeklyCompletion.length === 0 ? (
            <EmptyState
              title="No weekly stats yet"
              description="Weekly completion statistics appear once workout logs are recorded."
            />
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={weeklyCompletion}
                  margin={{ top: 10, right: 12, left: -16, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                  <XAxis dataKey="week" tick={{ fontSize: 12, fill: '#a1a1aa' }} />
                  <YAxis tick={{ fontSize: 12, fill: '#a1a1aa' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#18181b',
                      borderRadius: '0.75rem',
                      borderColor: '#27272a',
                      color: '#fafafa',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', color: '#a1a1aa' }} />
                  <Bar dataKey="completed" name="Completed" fill="#ef4444" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="excused" name="Excused" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="missed" name="Missed" fill="#71717a" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      {/* Bottom Row: Recent Registrations & Recent Activity */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card
          className="lg:col-span-7"
          title="Recent Trainee Registrations"
          description="Newest members onboarded into coaching programs"
          action={
            <Link to="/trainees" className="text-xs font-medium text-red-400 hover:text-red-300">
              View all →
            </Link>
          }
        >
          {recentRegistrations.length === 0 ? (
            <EmptyState
              title="No trainees registered"
              description="Add a trainee from the Trainees page to begin tracking progress."
            />
          ) : (
            <div className="divide-y divide-zinc-800">
              {recentRegistrations.map((t) => (
                <Link
                  key={t.id}
                  to={`/trainees/${t.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0 hover:bg-zinc-800/50 rounded-lg px-2 -mx-2 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar name={t.name} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-zinc-100">{t.name}</p>
                      <p className="truncate text-xs text-zinc-400">
                        Coach: {t.assignedTrainerName} • {FITNESS_GOAL_LABELS[t.fitnessGoal]}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-zinc-500">
                      Joined {formatDate(t.startDate)}
                    </span>
                    <StatusBadge
                      label={t.status === 'active' ? 'Active' : 'Inactive'}
                      tone={getStatusTone(t.status)}
                    />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <Card
          className="lg:col-span-5"
          title="Recent Activity"
          description="Latest logs, measurements, and trainer follow-ups"
        >
          {activityFeed.length === 0 ? (
            <EmptyState title="No recent activity" description="Activity appears as trainees and trainers log updates." />
          ) : (
            <ol className="space-y-4">
              {activityFeed.map((item) => (
                <li key={item.id} className="flex items-start gap-3">
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-red-500" />
                  <div className="min-w-0 flex-1 text-xs leading-relaxed">
                    <p className="text-zinc-300">
                      <strong className="font-semibold text-zinc-100">{item.actorName}</strong>{' '}
                      {item.action}{' '}
                      <span className="font-medium text-zinc-200">{item.target}</span>
                    </p>
                    <p className="mt-0.5 text-[11px] text-zinc-500">
                      {formatDateTime(item.timestamp)}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </div>
  );
}

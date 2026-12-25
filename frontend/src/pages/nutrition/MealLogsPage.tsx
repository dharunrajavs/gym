import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2, Flame, Plus, Utensils, XCircle } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import type { Resolver } from 'react-hook-form';
import { z } from 'zod';
import {
  Button,
  Card,
  DatePicker,
  EmptyState,
  ErrorState,
  FilterDropdown,
  Input,
  LoadingSkeleton,
  Modal,
  PageHeader,
  SampleDataBanner,
  SearchBar,
  Select,
  StatCard,
  StatusBadge,
  Textarea,
  notify,
} from '../../components/ui';
import { useAuth } from '../../context/useAuth';
import {
  mealLogService,
  nutritionPlanService,
  traineeService,
} from '../../services/apiService';
import type { MealCategory, MealLog, NutritionPlan, Trainee } from '../../types';
import { formatDate, getTodayIso, MEAL_CATEGORY_LABELS } from '../../utils/formatters';

const mealLogSchema = z.object({
  traineeId: z.string().min(1, 'Select a trainee.'),
  nutritionPlanId: z.string().optional(),
  mealDate: z.string().min(1, 'Meal date is required.'),
  category: z.enum(['breakfast', 'morning_snack', 'lunch', 'evening_snack', 'dinner']),
  mealTitle: z.string().min(2, 'Enter the meal description or title.'),
  completed: z.boolean(),
  caloriesActual: z
    .union([z.coerce.number().min(0).max(5000), z.literal(''), z.undefined()])
    .optional(),
  notes: z.string().optional(),
});

type MealLogFormValues = z.infer<typeof mealLogSchema>;

const CATEGORY_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'breakfast', label: 'Breakfast' },
  { value: 'morning_snack', label: 'Morning Snack' },
  { value: 'lunch', label: 'Lunch' },
  { value: 'evening_snack', label: 'Evening Snack' },
  { value: 'dinner', label: 'Dinner' },
];

export function MealLogsPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSample, setIsSample] = useState(true);

  const [logs, setLogs] = useState<MealLog[]>([]);
  const [trainees, setTrainees] = useState<Trainee[]>([]);
  const [plans, setPlans] = useState<NutritionPlan[]>([]);

  const [search, setSearch] = useState('');
  const [traineeFilter, setTraineeFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);

  const canCreateMealLog = user?.role === 'admin' || user?.role === 'trainee';

  const {
    register,
    handleSubmit,
    reset,
    control,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<MealLogFormValues>({
    resolver: zodResolver(mealLogSchema) as Resolver<MealLogFormValues>,
    defaultValues: {
      traineeId: user?.role === 'trainee' ? user.id : '',
      mealDate: getTodayIso(),
      category: 'breakfast',
      mealTitle: '',
      completed: true,
      caloriesActual: '',
      notes: '',
    },
  });

  const watchedTraineeId = useWatch({ control, name: 'traineeId' });
  const watchedCategory = useWatch({ control, name: 'category' });
  const userId = user?.id;
  const userEmail = user?.email?.trim().toLowerCase() ?? '';
  const userRole = user?.role;

  const myTraineeIdSet = useMemo(() => {
    const ids = new Set<string>();
    if (userId) ids.add(userId);
    if (userRole === 'trainee') {
      for (const t of trainees) {
        const matchesSelf =
          t.id === userId ||
          t.uid === userId ||
          t.userId === userId ||
          (userEmail && t.email.trim().toLowerCase() === userEmail);
        if (matchesSelf) {
          ids.add(t.id);
          if (t.uid) ids.add(t.uid);
          if (t.userId) ids.add(t.userId);
        }
      }
    }
    return ids;
  }, [trainees, userEmail, userId, userRole]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [logRes, planRes, traineeRes] = await Promise.all([
        mealLogService.list(),
        nutritionPlanService.list(),
        userRole === 'admin' || userRole === 'trainer' || userRole === 'trainee'
          ? traineeService.list()
          : Promise.resolve({ data: [] as Trainee[], isSampleData: true }),
      ]);
      setLogs(logRes.data);
      setPlans(planRes.data);
      setTrainees(traineeRes.data);
      setIsSample(logRes.isSampleData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load meal logs.');
    } finally {
      setLoading(false);
    }
  }, [userRole]);

  useEffect(() => {
    let active = true;
    Promise.all([
      mealLogService.list(),
      nutritionPlanService.list(),
      userRole === 'admin' || userRole === 'trainer' || userRole === 'trainee'
        ? traineeService.list()
        : Promise.resolve({ data: [] as Trainee[], isSampleData: true }),
    ])
      .then(([logRes, planRes, traineeRes]) => {
        if (!active) return;
        setLogs(logRes.data);
        setPlans(planRes.data);
        setTrainees(traineeRes.data);
        setIsSample(logRes.isSampleData);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load meal logs.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userRole]);

  useEffect(() => {
    if (!userId) return;
    const unsubMeals = mealLogService.subscribe(
      (next) => setLogs(next),
      (err) => notify.error('Live meal log sync interrupted', err.message)
    );
    const unsubPlans = nutritionPlanService.subscribe(
      (next) => setPlans(next),
      (err) => notify.error('Live nutrition plan sync interrupted', err.message)
    );
    return () => {
      unsubMeals();
      unsubPlans();
    };
  }, [userId]);

  // Pre-fill meal title & plan link when choosing a trainee + category if an assigned plan matches
  useEffect(() => {
    if (!modalOpen || !watchedTraineeId) return;
    const targetProfile = trainees.find(
      (t) =>
        t.id === watchedTraineeId ||
        t.uid === watchedTraineeId ||
        t.userId === watchedTraineeId
    );
    const assignedPlan =
      plans.find((p) => p.id === targetProfile?.currentNutritionPlanId) ??
      plans.find((p) => p.assignedTraineeIds.includes(watchedTraineeId));
    if (assignedPlan) {
      setValue('nutritionPlanId', assignedPlan.id);
      const matchingMeal = assignedPlan.meals.find((m) => m.category === watchedCategory);
      if (matchingMeal) {
        setValue('mealTitle', matchingMeal.title);
        setValue('caloriesActual', matchingMeal.calories);
      }
    }
  }, [modalOpen, watchedTraineeId, watchedCategory, plans, trainees, setValue]);

  const visibleLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((log) => {
      if (userRole === 'trainee' && !myTraineeIdSet.has(log.traineeId)) return false;
      if (traineeFilter !== 'all' && log.traineeId !== traineeFilter) return false;
      if (categoryFilter !== 'all' && log.category !== categoryFilter) return false;
      if (statusFilter === 'completed' && !log.completed) return false;
      if (statusFilter === 'missed' && log.completed) return false;
      if (
        q &&
        !log.mealTitle.toLowerCase().includes(q) &&
        !log.traineeName.toLowerCase().includes(q) &&
        !(log.notes ?? '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [logs, search, traineeFilter, categoryFilter, statusFilter, myTraineeIdSet, userRole]);

  const stats = useMemo(() => {
    const total = visibleLogs.length;
    const completed = visibleLogs.filter((l) => l.completed).length;
    const adherencePct = total > 0 ? Math.round((completed / total) * 100) : 0;
    const withCal = visibleLogs.filter((l) => typeof l.caloriesActual === 'number');
    const avgCalories =
      withCal.length > 0
        ? Math.round(withCal.reduce((sum, l) => sum + (l.caloriesActual ?? 0), 0) / withCal.length)
        : 0;
    return { total, completed, adherencePct, avgCalories };
  }, [visibleLogs]);

  const openLogModal = () => {
    const defaultTrainee = user?.role === 'trainee' ? user.id : trainees[0]?.id ?? '';
    reset({
      traineeId: defaultTrainee,
      nutritionPlanId: '',
      mealDate: getTodayIso(),
      category: 'breakfast',
      mealTitle: '',
      completed: true,
      caloriesActual: '',
      notes: '',
    });
    setModalOpen(true);
  };

  const onSubmit = async (values: MealLogFormValues) => {
    try {
      const traineeName =
        user?.role === 'trainee'
          ? user.name
          : trainees.find((t) => t.id === values.traineeId)?.name ?? 'Trainee';

      const createdRes = await mealLogService.create({
        traineeId: values.traineeId,
        traineeName,
        nutritionPlanId: values.nutritionPlanId || undefined,
        mealDate: values.mealDate,
        category: values.category as MealCategory,
        mealTitle: values.mealTitle,
        completed: values.completed,
        caloriesActual:
          values.caloriesActual === '' || values.caloriesActual === undefined
            ? undefined
            : Number(values.caloriesActual),
        notes: values.notes || undefined,
      });

      setLogs((prev) => [createdRes.data, ...prev]);
      notify.success('Meal log recorded', `${values.mealTitle} saved for ${formatDate(values.mealDate)}.`);
      setModalOpen(false);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to save meal log.');
    }
  };

  if (loading) return <LoadingSkeleton variant="table" rows={6} />;
  if (error) return <ErrorState message={error} onRetry={() => void loadData()} />;

  return (
    <div className="space-y-6">
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-zinc-400">
            Track daily meal completion, actual caloric intake, and nutrition plan adherence.
          </p>
          {canCreateMealLog && (
            <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={openLogModal}>
              Log Meal
            </Button>
          )}
        </div>
      ) : (
        <>
          <PageHeader
            title="Meal Logs"
            subtitle="Track daily meal completion, actual caloric intake, and nutrition plan adherence."
            actions={
              canCreateMealLog ? (
                <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openLogModal}>
                  Log Meal
                </Button>
              ) : null
            }
          />
          {isSample && <SampleDataBanner />}
        </>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Logged Meals"
          value={stats.total}
          subtitle="Matching active filters"
          icon={<Utensils className="h-5 w-5" />}
        />
        <StatCard
          title="Completed Meals"
          value={stats.completed}
          subtitle="Marked as consumed"
          icon={<CheckCircle2 className="h-5 w-5" />}
          tone="success"
        />
        <StatCard
          title="Meal Adherence"
          value={`${stats.adherencePct}%`}
          subtitle="Completed vs logged entries"
          icon={<Utensils className="h-5 w-5" />}
          tone="indigo"
        />
        <StatCard
          title="Avg Logged Calories"
          value={stats.avgCalories > 0 ? `${stats.avgCalories} kcal` : '—'}
          subtitle="Across entries with calories"
          icon={<Flame className="h-5 w-5" />}
          tone="warning"
        />
      </div>

      {/* Filters */}
      <Card>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <SearchBar
            value={search}
            onChange={setSearch}
            placeholder="Search meal, trainee, notes..."
          />
          {user?.role !== 'trainee' && trainees.length > 0 && (
            <FilterDropdown
              label="Trainee"
              value={traineeFilter}
              onChange={setTraineeFilter}
              options={[
                { value: 'all', label: 'All Trainees' },
                ...trainees.map((t) => ({ value: t.id, label: t.name })),
              ]}
            />
          )}
          <FilterDropdown
            label="Category"
            value={categoryFilter}
            onChange={setCategoryFilter}
            options={[{ value: 'all', label: 'All Meals' }, ...CATEGORY_OPTIONS]}
          />
          <FilterDropdown
            label="Status"
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: 'all', label: 'All Statuses' },
              { value: 'completed', label: 'Completed' },
              { value: 'missed', label: 'Missed / Skipped' },
            ]}
          />
        </div>
      </Card>

      {/* Meal Logs List */}
      {visibleLogs.length === 0 ? (
        <EmptyState
          title="No meal logs found"
          description={
            canCreateMealLog
              ? 'Log a meal entry to track daily nutrition adherence.'
              : 'No meal entries match the current filters.'
          }
          icon={<Utensils className="h-6 w-6" />}
          action={
            canCreateMealLog ? (
              <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openLogModal}>
                Log Meal
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-3">
          {visibleLogs.map((log) => (
            <Card key={log.id}>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-zinc-100">{log.mealTitle}</span>
                    <StatusBadge
                      label={MEAL_CATEGORY_LABELS[log.category]}
                      tone="indigo"
                      dot={false}
                    />
                    <StatusBadge
                      label={log.completed ? 'Completed' : 'Skipped'}
                      tone={log.completed ? 'success' : 'error'}
                    />
                  </div>
                  <p className="text-xs text-zinc-400">
                    {log.traineeName} • {formatDate(log.mealDate)}
                    {typeof log.caloriesActual === 'number' ? ` • ${log.caloriesActual} kcal` : ''}
                  </p>
                  {log.notes && <p className="text-xs text-zinc-300">{log.notes}</p>}
                </div>

                <div className="flex items-center gap-2 text-xs text-zinc-400">
                  {log.completed ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <XCircle className="h-4 w-4 text-red-400" />
                  )}
                  <span>{log.completed ? 'Adhered' : 'Missed'}</span>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Log Meal Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Record Daily Meal Log"
        description="Log completed or skipped meals against your nutrition plan."
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="meal-log-form" isLoading={isSubmitting}>
              Save Meal Log
            </Button>
          </>
        }
      >
        <form id="meal-log-form" onSubmit={(e) => void handleSubmit(onSubmit)(e)} className="space-y-4">
          {user?.role === 'trainee' ? (
            <input type="hidden" {...register('traineeId')} />
          ) : (
            <Select
              label="Trainee"
              required
              options={trainees.map((t) => ({ value: t.id, label: t.name }))}
              error={errors.traineeId?.message}
              {...register('traineeId')}
            />
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <DatePicker
              label="Meal Date"
              required
              error={errors.mealDate?.message}
              {...register('mealDate')}
            />
            <Select
              label="Meal Category"
              required
              options={CATEGORY_OPTIONS}
              error={errors.category?.message}
              {...register('category')}
            />
          </div>

          <Input
            label="Meal Title"
            required
            placeholder="e.g. Grilled Chicken Quinoa Bowl"
            error={errors.mealTitle?.message}
            {...register('mealTitle')}
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Actual Calories (kcal)"
              type="number"
              placeholder="e.g. 580"
              error={errors.caloriesActual?.message}
              {...register('caloriesActual')}
            />
            <label className="mt-6 flex items-center gap-2.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-red-600 focus:ring-red-500"
                {...register('completed')}
              />
              Completed as scheduled
            </label>
          </div>

          <Textarea
            label="Notes"
            rows={2}
            placeholder="Optional substitutions, hunger cues, or timing notes..."
            {...register('notes')}
          />
        </form>
      </Modal>
    </div>
  );
}

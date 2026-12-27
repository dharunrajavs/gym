import { zodResolver } from '@hookform/resolvers/zod';
import {
  Apple,
  CheckCircle2,
  Edit2,
  Eye,
  Plus,
  ShieldCheck,
  UserPlus,
  Utensils,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import type { Resolver } from 'react-hook-form';
import { useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import {
  Button,
  Card,
  ConfirmationDialog,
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
  StatusBadge,
  Tabs,
  Textarea,
  getStatusTone,
  notify,
} from '../../components/ui';
import { MealLogsPage } from './MealLogsPage';
import { useAuth } from '../../context/useAuth';
import { nutritionPlanService, traineeService } from '../../services/apiService';
import type {
  ApprovalStatus,
  FitnessGoalType,
  MealCategory,
  NutritionPlan,
  Trainee,
} from '../../types';
import {
  APPROVAL_STATUS_LABELS,
  FITNESS_GOAL_LABELS,
  formatDate,
  MEAL_CATEGORY_LABELS,
} from '../../utils/formatters';
import {
  matchesTraineeProfile,
  normalizeTraineeEmail,
} from '../../utils/scheduleStatus';

const MEAL_CATEGORIES: MealCategory[] = [
  'breakfast',
  'morning_snack',
  'lunch',
  'evening_snack',
  'dinner',
];

const mealSchema = z.object({
  id: z.string(),
  category: z.enum(['breakfast', 'morning_snack', 'lunch', 'evening_snack', 'dinner']),
  title: z.string().min(2, 'Meal title required'),
  timeSlot: z.string().min(2, 'Time slot required'),
  calories: z.coerce.number().min(50).max(3000),
  proteinGrams: z.coerce.number().min(0).max(300),
  carbsGrams: z.coerce.number().min(0).max(400),
  fatsGrams: z.coerce.number().min(0).max(200),
  itemsText: z.string().min(2, 'List meal items'),
  notes: z.string().optional(),
});

const nutritionSchema = z.object({
  name: z.string().min(3, 'Plan name required'),
  description: z.string().min(10, 'Description required'),
  fitnessGoal: z.enum([
    'fat_loss',
    'muscle_gain',
    'strength',
    'endurance',
    'flexibility',
    'general_fitness',
  ]),
  dailyCalorieTarget: z.coerce.number().min(1000).max(6000),
  proteinPct: z.coerce.number().min(10).max(60),
  carbsPct: z.coerce.number().min(10).max(70),
  fatsPct: z.coerce.number().min(10).max(60),
  approvalStatus: z.enum(['draft', 'pending_review', 'approved', 'revision_requested']),
  approvedByProfessional: z.string().optional(),
  professionalCredentials: z.string().optional(),
  nutritionNotes: z.string().optional(),
  meals: z.array(mealSchema).min(1),
});

type NutritionFormValues = z.infer<typeof nutritionSchema>;

export function NutritionPlansPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const showLogsTab = user?.role === 'trainer' || user?.role === 'trainee';
  const activeTab = showLogsTab && searchParams.get('tab') === 'logs' ? 'logs' : 'plans';
  const setActiveTab = (tab: string) => {
    setSearchParams(tab === 'logs' ? { tab: 'logs' } : {}, { replace: true });
  };
  const canEdit =
    user?.role === 'admin' ||
    user?.role === 'trainer' ||
    user?.role === 'nutrition_professional';
  const canApprove =
    user?.role === 'admin' || user?.role === 'nutrition_professional';
  const canModifyPlan = (plan: NutritionPlan) =>
    user?.role === 'admin' ||
    user?.role === 'nutrition_professional' ||
    (user?.role === 'trainer' && (!plan.createdById || plan.createdById === user.id));

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSample, setIsSample] = useState(true);

  const [plans, setPlans] = useState<NutritionPlan[]>([]);
  const [nutritionSyncKey, setNutritionSyncKey] = useState(0);
  const [trainees, setTrainees] = useState<Trainee[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [selectedPlan, setSelectedPlan] = useState<NutritionPlan | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<NutritionPlan | null>(null);
  const [assignTarget, setAssignTarget] = useState<NutritionPlan | null>(null);
  const [selectedTraineeIds, setSelectedTraineeIds] = useState<string[]>([]);
  const [assignSaving, setAssignSaving] = useState(false);
  const [approveTarget, setApproveTarget] = useState<NutritionPlan | null>(null);
  const [approveLoading, setApproveLoading] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<NutritionFormValues>({
    resolver: zodResolver(nutritionSchema) as Resolver<NutritionFormValues>,
  });

  const { fields } = useFieldArray({ control, name: 'meals' });

  const userId = user?.id;
  const userEmail = normalizeTraineeEmail(user?.email);
  const userRole = user?.role;

  const filterVisiblePlans = useCallback(
    (loadedPlans: NutritionPlan[], loadedTrainees: Trainee[]) => {
      if (userRole !== 'trainee' || !userId) return loadedPlans;
      const matchedProfile = loadedTrainees.find((t) =>
        matchesTraineeProfile(t, userId, userEmail)
      );
      const ids = new Set<string>(
        [userId, matchedProfile?.id, matchedProfile?.uid, matchedProfile?.userId].filter(
          (v): v is string => Boolean(v)
        )
      );
      return loadedPlans.filter(
        (p) =>
          (p.approvalStatus ?? '').trim().toLowerCase() === 'approved' &&
          (p.id === matchedProfile?.currentNutritionPlanId ||
            p.assignedTraineeIds.some((id) => ids.has(id)))
      );
    },
    [userEmail, userId, userRole]
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [npRes, tRes] = await Promise.all([
        nutritionPlanService.list(),
        traineeService.list(),
      ]);
      setPlans(filterVisiblePlans(npRes.data, tRes.data));
      setTrainees(tRes.data);
      setIsSample(npRes.isSampleData);
      setNutritionSyncKey((k) => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load nutrition plans.');
    } finally {
      setLoading(false);
    }
  }, [filterVisiblePlans]);

  useEffect(() => {
    let active = true;
    Promise.all([nutritionPlanService.list(), traineeService.list()])
      .then(([npRes, tRes]) => {
        if (!active) return;
        setPlans(filterVisiblePlans(npRes.data, tRes.data));
        setTrainees(tRes.data);
        setIsSample(npRes.isSampleData);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load nutrition plans.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filterVisiblePlans]);

  useEffect(() => {
    if (!userId) return;
    return nutritionPlanService.subscribe(
      (next) => {
        setPlans(filterVisiblePlans(next, trainees));
      },
      (err) => {
        notify.error('Live nutrition plan sync interrupted', err.message);
      }
    );
  }, [filterVisiblePlans, nutritionSyncKey, trainees, userId]);

  const filteredPlans = useMemo(() => {
    const q = search.trim().toLowerCase();
    return plans.filter((p) => {
      const matchesQ =
        !q || p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q);
      const matchesStatus = statusFilter === 'all' || p.approvalStatus === statusFilter;
      return matchesQ && matchesStatus;
    });
  }, [plans, search, statusFilter]);

  const openCreate = () => {
    setEditingPlan(null);
    reset({
      name: '',
      description: '',
      fitnessGoal: 'fat_loss',
      dailyCalorieTarget: 2100,
      proteinPct: 30,
      carbsPct: 45,
      fatsPct: 25,
      approvalStatus: 'pending_review',
      approvedByProfessional: '',
      professionalCredentials: '',
      nutritionNotes: '',
      meals: MEAL_CATEGORIES.map((category, idx) => ({
        id: `m-new-${idx}`,
        category,
        title: '',
        timeSlot:
          category === 'breakfast'
            ? '07:30 AM'
            : category === 'morning_snack'
              ? '10:30 AM'
              : category === 'lunch'
                ? '01:00 PM'
                : category === 'evening_snack'
                  ? '04:30 PM'
                  : '08:00 PM',
        calories: 400,
        proteinGrams: 30,
        carbsGrams: 40,
        fatsGrams: 12,
        itemsText: '',
        notes: '',
      })),
    });
    setFormOpen(true);
  };

  const openEdit = (plan: NutritionPlan) => {
    setEditingPlan(plan);
    reset({
      name: plan.name,
      description: plan.description,
      fitnessGoal: plan.fitnessGoal,
      dailyCalorieTarget: plan.dailyCalorieTarget,
      proteinPct: plan.macroSplit.proteinPct,
      carbsPct: plan.macroSplit.carbsPct,
      fatsPct: plan.macroSplit.fatsPct,
      approvalStatus: plan.approvalStatus,
      approvedByProfessional: plan.approvedByProfessional ?? '',
      professionalCredentials: plan.professionalCredentials ?? '',
      nutritionNotes: plan.nutritionNotes ?? '',
      meals: MEAL_CATEGORIES.map((cat, idx) => {
        const existing = plan.meals.find((m) => m.category === cat);
        return (
          existing
            ? {
                ...existing,
                itemsText: existing.items.join(', '),
              }
            : {
                id: `m-edit-${idx}`,
                category: cat,
                title: '',
                timeSlot: '12:00 PM',
                calories: 300,
                proteinGrams: 20,
                carbsGrams: 30,
                fatsGrams: 10,
                itemsText: '',
                notes: '',
              }
        );
      }),
    });
    setFormOpen(true);
  };

  const onSubmit = async (values: NutritionFormValues) => {
    const formattedMeals = values.meals.map((m) => ({
      id: m.id,
      category: m.category,
      title: m.title,
      timeSlot: m.timeSlot,
      calories: m.calories,
      proteinGrams: m.proteinGrams,
      carbsGrams: m.carbsGrams,
      fatsGrams: m.fatsGrams,
      items: m.itemsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      notes: m.notes,
    }));

    try {
      if (editingPlan) {
        const res = await nutritionPlanService.update(editingPlan.id, {
          name: values.name,
          description: values.description,
          fitnessGoal: values.fitnessGoal as FitnessGoalType,
          dailyCalorieTarget: values.dailyCalorieTarget,
          macroSplit: {
            proteinPct: values.proteinPct,
            carbsPct: values.carbsPct,
            fatsPct: values.fatsPct,
          },
          approvalStatus: values.approvalStatus as ApprovalStatus,
          approvedByProfessional: values.approvedByProfessional || undefined,
          professionalCredentials: values.professionalCredentials || undefined,
          nutritionNotes: values.nutritionNotes,
          meals: formattedMeals,
        });
        setPlans((prev) => prev.map((p) => (p.id === res.data.id ? res.data : p)));
        notify.success('Nutrition plan updated');
      } else {
        const res = await nutritionPlanService.create({
          name: values.name,
          description: values.description,
          fitnessGoal: values.fitnessGoal as FitnessGoalType,
          dailyCalorieTarget: values.dailyCalorieTarget,
          macroSplit: {
            proteinPct: values.proteinPct,
            carbsPct: values.carbsPct,
            fatsPct: values.fatsPct,
          },
          approvalStatus: values.approvalStatus as ApprovalStatus,
          approvedByProfessional: values.approvedByProfessional || undefined,
          professionalCredentials: values.professionalCredentials || undefined,
          approvedAt:
            values.approvalStatus === 'approved' ? new Date().toISOString() : undefined,
          nutritionNotes: values.nutritionNotes,
          meals: formattedMeals,
          assignedTraineeIds: [],
          createdBy: user?.name ?? 'Coach',
        });
        setPlans((prev) => [res.data, ...prev]);
        notify.success('Nutrition plan created');
      }
      setFormOpen(false);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to save nutrition plan.');
    }
  };

  const handleAssignSave = async () => {
    if (!assignTarget) return;
    setAssignSaving(true);
    try {
      const res = await nutritionPlanService.assignToTrainees(assignTarget.id, selectedTraineeIds);
      setPlans((prev) => prev.map((p) => (p.id === res.data.id ? res.data : p)));
      notify.success(
        'Nutrition plan assigned',
        `${res.data.assignedTraineeIds.length} trainee(s) assigned.`
      );
      setAssignTarget(null);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to assign nutrition plan.');
    } finally {
      setAssignSaving(false);
    }
  };

  const handleConfirmApprove = async () => {
    if (!approveTarget) return;
    setApproveLoading(true);
    try {
      const res = await nutritionPlanService.setApprovalStatus(
        approveTarget.id,
        'approved',
        user?.name ?? 'Administrator',
        user?.role === 'admin' ? 'Studio Clinical & Program Oversight' : undefined
      );
      setPlans((prev) => prev.map((p) => (p.id === res.data.id ? res.data : p)));
      notify.success(
        'Nutrition plan approved',
        res.data.assignedTraineeIds.length > 0
          ? `"${res.data.name}" is now visible to ${res.data.assignedTraineeIds.length} assigned trainee(s).`
          : `"${res.data.name}" is approved. Click Assign to share it with trainees.`
      );
      setApproveTarget(null);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Approval failed.');
    } finally {
      setApproveLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={showLogsTab ? 'Nutrition & Meal Logs' : 'Nutrition Plans'}
        subtitle="Manage daily meal schedules across all five meal windows with professional dietitian approval tracking."
        actions={
          canEdit && activeTab === 'plans' && (
            <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
              Create Nutrition Plan
            </Button>
          )
        }
      />

      {isSample && <SampleDataBanner />}

      {showLogsTab && (
        <Tabs
          items={[
            {
              id: 'plans',
              label: 'Nutrition Plans',
              icon: <Apple className="h-4 w-4" />,
              badge: plans.length,
            },
            {
              id: 'logs',
              label: 'Meal Logs',
              icon: <Utensils className="h-4 w-4" />,
            },
          ]}
          activeTab={activeTab}
          onChange={setActiveTab}
        />
      )}

      {showLogsTab && activeTab === 'logs' ? (
        <MealLogsPage embedded />
      ) : (
        <>
      <div className="flex flex-col gap-3 rounded-xl border border-zinc-800 bg-zinc-900/90 p-4 shadow-2xs sm:flex-row sm:items-center sm:justify-between">
        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Search nutrition plans..."
          className="w-full sm:max-w-xs"
        />
        <FilterDropdown
          label="Approval"
          value={statusFilter}
          onChange={setStatusFilter}
          options={Object.entries(APPROVAL_STATUS_LABELS).map(([value, label]) => ({
            value,
            label,
          }))}
        />
      </div>

      {loading ? (
        <LoadingSkeleton variant="cards" />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadData()} />
      ) : filteredPlans.length === 0 ? (
        <EmptyState
          title="No nutrition plans found"
          description="Create a structured nutrition plan or adjust your filter."
          icon={<Apple className="h-6 w-6" />}
        />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {filteredPlans.map((plan) => (
            <Card key={plan.id}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge
                      label={FITNESS_GOAL_LABELS[plan.fitnessGoal]}
                      tone="indigo"
                      dot={false}
                    />
                    <StatusBadge
                      label={APPROVAL_STATUS_LABELS[plan.approvalStatus]}
                      tone={getStatusTone(plan.approvalStatus)}
                    />
                  </div>
                  <h3 className="text-base font-semibold text-zinc-100">{plan.name}</h3>
                </div>
                <span className="rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-400 tabular-nums">
                  {plan.dailyCalorieTarget} kcal
                </span>
              </div>

              <p className="mt-2 text-xs leading-relaxed text-zinc-400">{plan.description}</p>

              {/* Macro Breakdown */}
              <div className="mt-3 flex items-center gap-3 text-xs text-zinc-300">
                <span className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-medium">
                  Protein {plan.macroSplit.proteinPct}%
                </span>
                <span className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-medium">
                  Carbs {plan.macroSplit.carbsPct}%
                </span>
                <span className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-medium">
                  Fats {plan.macroSplit.fatsPct}%
                </span>
              </div>

              {plan.approvedByProfessional && (
                <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-500/25 bg-emerald-950/25 px-3 py-2 text-xs text-emerald-300">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span>
                    Approved by <strong>{plan.approvedByProfessional}</strong>
                    {plan.professionalCredentials ? ` (${plan.professionalCredentials})` : ''}
                  </span>
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-3">
                <span className="text-[11px] text-zinc-500">
                  {plan.assignedTraineeIds.length} trainee(s) • Updated {formatDate(plan.updatedAt)}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    leftIcon={<Eye className="h-3.5 w-3.5" />}
                    onClick={() => setSelectedPlan(plan)}
                  >
                    Meal Schedule
                  </Button>
                  {canEdit && (
                    <>
                      <Button
                        size="sm"
                        variant="ghost"
                        leftIcon={<UserPlus className="h-3.5 w-3.5" />}
                        onClick={() => {
                          setAssignTarget(plan);
                          setSelectedTraineeIds(plan.assignedTraineeIds);
                        }}
                      >
                        Assign
                      </Button>
                      {canModifyPlan(plan) && (
                        <Button
                          size="sm"
                          variant="outline"
                          leftIcon={<Edit2 className="h-3.5 w-3.5" />}
                          onClick={() => openEdit(plan)}
                        >
                          Edit
                        </Button>
                      )}
                    </>
                  )}
                  {canApprove && plan.approvalStatus !== 'approved' && (
                    <Button
                      size="sm"
                      leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                      onClick={() => setApproveTarget(plan)}
                    >
                      Approve
                    </Button>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
        </>
      )}

      {/* Daily Meal Schedule Modal */}
      <Modal
        isOpen={Boolean(selectedPlan)}
        onClose={() => setSelectedPlan(null)}
        title={selectedPlan?.name ?? 'Daily Meal Schedule'}
        description={
          selectedPlan
            ? `${selectedPlan.dailyCalorieTarget} kcal/day • ${selectedPlan.macroSplit.proteinPct}%P / ${selectedPlan.macroSplit.carbsPct}%C / ${selectedPlan.macroSplit.fatsPct}%F`
            : undefined
        }
        size="xl"
      >
        {selectedPlan && (
          <div className="space-y-4">
            {selectedPlan.approvedByProfessional ? (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-3.5 py-2.5 text-xs text-emerald-200">
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>
                  Professionally reviewed &amp; approved by{' '}
                  <strong>{selectedPlan.approvedByProfessional}</strong>
                  {selectedPlan.professionalCredentials
                    ? ` — ${selectedPlan.professionalCredentials}`
                    : ''}
                </span>
              </div>
            ) : (
              <div className="rounded-lg border border-amber-500/30 bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-200">
                Pending review by a licensed nutritionist or authorized professional.
              </div>
            )}

            <div className="space-y-3">
              {selectedPlan.meals.map((meal) => (
                <div
                  key={meal.id}
                  className="rounded-xl border border-zinc-800 bg-zinc-950/50 p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-red-400">
                        {MEAL_CATEGORY_LABELS[meal.category]} • {meal.timeSlot}
                      </span>
                      <h4 className="text-sm font-semibold text-zinc-100">{meal.title}</h4>
                    </div>
                    <div className="flex items-center gap-2 text-xs font-medium">
                      <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-emerald-400">
                        {meal.calories} kcal
                      </span>
                      <span className="text-zinc-400">
                        {meal.proteinGrams}g P • {meal.carbsGrams}g C • {meal.fatsGrams}g F
                      </span>
                    </div>
                  </div>
                  <ul className="list-disc pl-5 text-xs text-zinc-300 space-y-0.5">
                    {meal.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                  {meal.notes && (
                    <p className="text-xs italic text-zinc-400">Note: {meal.notes}</p>
                  )}
                </div>
              ))}
            </div>

            {selectedPlan.nutritionNotes && (
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 text-xs text-zinc-300">
                <strong>Nutrition Notes:</strong> {selectedPlan.nutritionNotes}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Create / Edit Nutrition Plan Modal */}
      <Modal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingPlan ? `Edit Nutrition Plan` : 'Create Nutrition Plan'}
        description="Structured 5-meal daily plan with professional approval metadata."
        size="xl"
      >
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Plan name"
              error={errors.name?.message}
              required
              {...register('name')}
            />
            <Select
              label="Fitness goal"
              options={Object.entries(FITNESS_GOAL_LABELS).map(([value, label]) => ({
                value,
                label,
              }))}
              {...register('fitnessGoal')}
            />
            <Input
              label="Daily calorie target (kcal)"
              type="number"
              error={errors.dailyCalorieTarget?.message}
              required
              {...register('dailyCalorieTarget')}
            />
            <Select
              label="Approval status"
              options={Object.entries(APPROVAL_STATUS_LABELS)
                .filter(([value]) => {
                  if (canApprove) return true;
                  if (value === 'draft' || value === 'pending_review') return true;
                  return editingPlan?.approvalStatus === value;
                })
                .map(([value, label]) => ({
                  value,
                  label,
                }))}
              disabled={
                !canApprove &&
                editingPlan !== null &&
                editingPlan.approvalStatus !== 'draft' &&
                editingPlan.approvalStatus !== 'pending_review'
              }
              hint={
                !canApprove
                  ? 'Trainers submit plans as Draft or Pending Review; admins or nutrition professionals approve.'
                  : undefined
              }
              {...register('approvalStatus')}
            />
            <Input
              label="Approving professional (RD / Nutritionist)"
              placeholder="e.g. Dr. Nina Kapoor, RD"
              {...register('approvedByProfessional')}
            />
            <Input
              label="Credentials"
              placeholder="Registered Dietitian & Sports Nutritionist"
              {...register('professionalCredentials')}
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <Input label="Protein (%)" type="number" {...register('proteinPct')} />
            <Input label="Carbs (%)" type="number" {...register('carbsPct')} />
            <Input label="Fats (%)" type="number" {...register('fatsPct')} />
          </div>

          <Textarea
            label="Plan description"
            error={errors.description?.message}
            required
            {...register('description')}
          />

          <div className="space-y-3 rounded-xl border border-zinc-800 p-4">
            <h4 className="text-sm font-semibold text-zinc-100">Daily Meal Schedule</h4>
            {fields.map((field, idx) => (
              <div key={field.id} className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-red-400">
                    {MEAL_CATEGORY_LABELS[field.category]}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-6">
                  <div className="sm:col-span-4">
                    <Input
                      label="Meal title"
                      placeholder="Oatmeal & Egg Whites"
                      error={errors.meals?.[idx]?.title?.message}
                      {...register(`meals.${idx}.title`)}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Input
                      label="Time"
                      placeholder="07:30 AM"
                      error={errors.meals?.[idx]?.timeSlot?.message}
                      {...register(`meals.${idx}.timeSlot`)}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Input
                    label="Calories"
                    type="number"
                    error={errors.meals?.[idx]?.calories?.message}
                    {...register(`meals.${idx}.calories`)}
                  />
                  <Input
                    label="Protein (g)"
                    type="number"
                    error={errors.meals?.[idx]?.proteinGrams?.message}
                    {...register(`meals.${idx}.proteinGrams`)}
                  />
                  <Input
                    label="Carbs (g)"
                    type="number"
                    error={errors.meals?.[idx]?.carbsGrams?.message}
                    {...register(`meals.${idx}.carbsGrams`)}
                  />
                  <Input
                    label="Fats (g)"
                    type="number"
                    error={errors.meals?.[idx]?.fatsGrams?.message}
                    {...register(`meals.${idx}.fatsGrams`)}
                  />
                </div>
                <Input
                  label="Food items (comma-separated)"
                  placeholder="150g grilled chicken, 150g quinoa, mixed greens"
                  error={errors.meals?.[idx]?.itemsText?.message}
                  {...register(`meals.${idx}.itemsText`)}
                />
              </div>
            ))}
          </div>

          <Textarea label="Nutrition Notes" {...register('nutritionNotes')} />

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={isSubmitting}>
              {editingPlan ? 'Save Changes' : 'Create Nutrition Plan'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Assign Modal */}
      <Modal
        isOpen={Boolean(assignTarget)}
        onClose={() => setAssignTarget(null)}
        title={`Assign "${assignTarget?.name ?? ''}"`}
        size="md"
      >
        <div className="space-y-4">
          {userRole === 'trainer' &&
            assignTarget &&
            assignTarget.assignedTraineeIds.some(
              (id) => !trainees.some((t) => t.id === id || t.uid === id || t.userId === id)
            ) && (
              <p className="rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-xs text-zinc-400">
                Trainees assigned under other coaches remain preserved when you save.
              </p>
            )}
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {trainees
              .filter((t) => t.status === 'active')
              .map((t) => {
                const checked = selectedTraineeIds.includes(t.id);
                return (
                  <label
                    key={t.id}
                    className={`flex items-center justify-between rounded-lg border p-3 text-sm cursor-pointer ${
                      checked ? 'border-red-500/40 bg-red-950/25' : 'border-zinc-800 hover:bg-zinc-800/60'
                    }`}
                  >
                    <div>
                      <p className="font-medium text-zinc-100">{t.name}</p>
                      <p className="text-xs text-zinc-400">
                        {t.email ? `${t.email} • ` : ''}
                        {FITNESS_GOAL_LABELS[t.fitnessGoal]}
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setSelectedTraineeIds((prev) =>
                          e.target.checked ? [...prev, t.id] : prev.filter((id) => id !== t.id)
                        )
                      }
                      className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-red-600"
                    />
                  </label>
                );
              })}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAssignTarget(null)}>
              Cancel
            </Button>
            <Button isLoading={assignSaving} onClick={() => void handleAssignSave()}>
              Save Assignments
            </Button>
          </div>
        </div>
      </Modal>

      {/* Approve Confirmation Dialog */}
      <ConfirmationDialog
        isOpen={Boolean(approveTarget)}
        onClose={() => setApproveTarget(null)}
        onConfirm={() => void handleConfirmApprove()}
        title="Approve Nutrition Plan"
        message={
          approveTarget && approveTarget.assignedTraineeIds.length === 0
            ? `Confirm administrator approval for "${approveTarget.name}"? 0 trainees are currently assigned — after approving, click Assign so trainees can view this plan.`
            : `Confirm administrator approval for "${approveTarget?.name ?? ''}"? Once approved, ${approveTarget?.assignedTraineeIds.length ?? 0} assigned trainee(s) will see it immediately.`
        }
        confirmLabel="Approve Plan"
        variant="primary"
        isLoading={approveLoading}
      />
    </div>
  );
}

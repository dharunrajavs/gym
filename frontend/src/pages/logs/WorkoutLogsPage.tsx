import { zodResolver } from '@hookform/resolvers/zod';
import { ClipboardCheck, Edit2, Eye, Plus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { Resolver } from 'react-hook-form';
import { z } from 'zod';
import { RoleAiAssistantPanel } from '../../components/ai/RoleAiAssistantPanel';
import {
  Button,
  DataTable,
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
  StatusBadge,
  Textarea,
  getStatusTone,
  notify,
} from '../../components/ui';
import type { DataTableColumn } from '../../components/ui';
import { useAuth } from '../../context/useAuth';
import {
  scheduleService,
  traineeService,
  workoutLogService,
  workoutPlanService,
} from '../../services/apiService';
import type {
  Trainee,
  WorkoutLog,
  WorkoutLogStatus,
  WorkoutPlan,
  WorkoutSchedule,
} from '../../types';
import { formatDate, getTodayIso, WORKOUT_LOG_STATUS_LABELS } from '../../utils/formatters';

const logFormSchema = z.object({
  traineeId: z.string().min(1, 'Select a trainee.'),
  workoutDate: z.string().min(1, 'Date is required.'),
  workoutPlanId: z.string().min(1, 'Select a workout plan.'),
  scheduledExercisesText: z.string().min(2, 'List scheduled exercises.'),
  status: z.enum(['completed', 'missed', 'excused', 'unreported']),
  durationMinutes: z.coerce.number().min(0).max(300),
  perceivedExertion: z.union([z.coerce.number().min(1).max(10), z.literal('')]).optional(),
  traineeNotes: z.string().optional(),
  trainerNotes: z.string().optional(),
});

type LogFormValues = z.infer<typeof logFormSchema>;

export function WorkoutLogsPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { user } = useAuth();
  const userId = user?.id;
  const userRole = user?.role;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSample, setIsSample] = useState(true);

  const [logs, setLogs] = useState<WorkoutLog[]>([]);
  const [schedules, setSchedules] = useState<WorkoutSchedule[]>([]);
  const [trainees, setTrainees] = useState<Trainee[]>([]);
  const [plans, setPlans] = useState<WorkoutPlan[]>([]);

  const [search, setSearch] = useState('');
  const [traineeFilter, setTraineeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('');

  const [detailLog, setDetailLog] = useState<WorkoutLog | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingLog, setEditingLog] = useState<WorkoutLog | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<LogFormValues>({
    resolver: zodResolver(logFormSchema) as Resolver<LogFormValues>,
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [lRes, tRes, pRes, sRes] = await Promise.all([
        workoutLogService.list(),
        traineeService.list(),
        workoutPlanService.list(),
        scheduleService.list(),
      ]);
      let visibleLogs = lRes.data;
      let visibleSchedules = sRes.data;
      if (userRole === 'trainer') {
        visibleLogs = visibleLogs.filter((l) => l.trainerId === userId);
        visibleSchedules = visibleSchedules.filter((s) => s.trainerId === userId);
      } else if (userRole === 'trainee') {
        visibleLogs = visibleLogs.filter((l) => l.traineeId === userId);
        visibleSchedules = visibleSchedules.filter((s) => s.traineeId === userId);
      }
      setLogs(visibleLogs);
      setSchedules(visibleSchedules);
      setTrainees(tRes.data);
      setPlans(pRes.data);
      setIsSample(lRes.isSampleData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load workout logs.');
    } finally {
      setLoading(false);
    }
  }, [userId, userRole]);

  useEffect(() => {
    let active = true;
    Promise.all([
      workoutLogService.list(),
      traineeService.list(),
      workoutPlanService.list(),
      scheduleService.list(),
    ])
      .then(([lRes, tRes, pRes, sRes]) => {
        if (!active) return;
        let visibleLogs = lRes.data;
        let visibleSchedules = sRes.data;
        if (userRole === 'trainer') {
          visibleLogs = visibleLogs.filter((l) => l.trainerId === userId);
          visibleSchedules = visibleSchedules.filter((s) => s.trainerId === userId);
        } else if (userRole === 'trainee') {
          visibleLogs = visibleLogs.filter((l) => l.traineeId === userId);
          visibleSchedules = visibleSchedules.filter((s) => s.traineeId === userId);
        }
        setLogs(visibleLogs);
        setSchedules(visibleSchedules);
        setTrainees(tRes.data);
        setPlans(pRes.data);
        setIsSample(lRes.isSampleData);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load workout logs.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId, userRole]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((log) => {
      const matchesSearch =
        !q ||
        (log.traineeName ?? '').toLowerCase().includes(q) ||
        (log.workoutPlanName ?? '').toLowerCase().includes(q);
      const matchesTrainee = traineeFilter === 'all' || log.traineeId === traineeFilter;
      const matchesStatus = statusFilter === 'all' || log.status === statusFilter;
      const matchesDate = !dateFilter || log.workoutDate === dateFilter;
      return matchesSearch && matchesTrainee && matchesStatus && matchesDate;
    });
  }, [logs, search, traineeFilter, statusFilter, dateFilter]);

  const openAddModal = () => {
    setEditingLog(null);
    const defaultTrainee =
      user?.role === 'trainee'
        ? trainees.find((t) => t.id === user.id) ?? trainees[0]
        : trainees[0];
    const defaultPlan = plans[0];
    reset({
      traineeId: defaultTrainee?.id ?? '',
      workoutDate: getTodayIso(),
      workoutPlanId: defaultPlan?.id ?? '',
      scheduledExercisesText: defaultPlan
        ? defaultPlan.exercises.map((e) => e.name).join(', ')
        : '',
      status: userRole === 'trainee' ? 'unreported' : 'completed',
      durationMinutes: 50,
      perceivedExertion: 7,
      traineeNotes: '',
      trainerNotes: '',
    });
    setFormOpen(true);
  };

  const openEditModal = (log: WorkoutLog) => {
    setEditingLog(log);
    reset({
      traineeId: log.traineeId,
      workoutDate: log.workoutDate,
      workoutPlanId: log.workoutPlanId,
      scheduledExercisesText: log.scheduledExercises.join(', '),
      status: log.status,
      durationMinutes: log.durationMinutes,
      perceivedExertion: log.perceivedExertion ?? '',
      traineeNotes: log.traineeNotes ?? '',
      trainerNotes: log.trainerNotes ?? '',
    });
    setFormOpen(true);
  };

  const onSubmit = async (values: LogFormValues) => {
    const trainee = trainees.find((t) => t.id === values.traineeId);
    const plan = plans.find((p) => p.id === values.workoutPlanId);
    const exercisesList = values.scheduledExercisesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const matchedCompletedSchedule =
      userRole === 'trainee' && !editingLog
        ? schedules.find(
            (s) =>
              s.traineeId === values.traineeId &&
              s.date === values.workoutDate &&
              s.workoutPlanId === values.workoutPlanId &&
              s.status === 'completed'
          )
        : undefined;
    // Prevent trainees from manually spoofing Completed status outside Start/Complete check-in flow.
    const safeStatus: WorkoutLogStatus =
      userRole === 'trainee'
        ? editingLog
          ? editingLog.status
          : matchedCompletedSchedule
            ? 'completed'
            : 'unreported'
        : (values.status as WorkoutLogStatus);

    try {
      if (editingLog) {
        const res = await workoutLogService.update(editingLog.id, {
          workoutDate: values.workoutDate,
          workoutPlanId: values.workoutPlanId,
          workoutPlanName: plan?.name ?? editingLog.workoutPlanName,
          scheduledExercises: exercisesList,
          status: safeStatus,
          durationMinutes: values.durationMinutes,
          perceivedExertion:
            values.perceivedExertion === '' ? undefined : Number(values.perceivedExertion),
          traineeNotes: values.traineeNotes,
          ...(userRole !== 'trainee' ? { trainerNotes: values.trainerNotes } : {}),
        });
        setLogs((prev) => prev.map((l) => (l.id === res.data.id ? res.data : l)));
        notify.success('Workout log updated');
      } else {
        const res = await workoutLogService.create({
          ...(matchedCompletedSchedule ? { scheduleId: matchedCompletedSchedule.id } : {}),
          traineeId: values.traineeId,
          traineeName: trainee?.name ?? user?.name ?? 'Trainee',
          trainerId:
            trainee?.assignedTrainerId ?? (user?.role === 'trainer' ? user.id : ''),
          workoutDate: values.workoutDate,
          workoutPlanId: values.workoutPlanId,
          workoutPlanName: plan?.name ?? 'Workout Plan',
          scheduledExercises: exercisesList,
          actualDetails:
            safeStatus === 'completed'
              ? exercisesList.map((name) => ({
                  exerciseName: name,
                  plannedSets: 3,
                  completedSets: 3,
                  plannedReps: '10',
                  actualReps: '10, 10, 10',
                }))
              : [],
          durationMinutes: safeStatus === 'completed' ? values.durationMinutes : 0,
          perceivedExertion:
            values.perceivedExertion === '' ? undefined : Number(values.perceivedExertion),
          status: safeStatus,
          traineeNotes: values.traineeNotes,
          ...(userRole !== 'trainee' ? { trainerNotes: values.trainerNotes } : {}),
        });
        setLogs((prev) => [res.data, ...prev]);
        notify.success('Workout log recorded');
      }
      setFormOpen(false);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to save workout log.');
    }
  };

  const columns: DataTableColumn<WorkoutLog>[] = [
    {
      key: 'trainee',
      header: 'Trainee',
      render: (row) => <span className="font-semibold text-zinc-100">{row.traineeName}</span>,
    },
    {
      key: 'date',
      header: 'Workout Date',
      render: (row) => <span className="tabular-nums text-zinc-400">{formatDate(row.workoutDate)}</span>,
    },
    {
      key: 'plan',
      header: 'Workout Plan',
      render: (row) => (
        <div>
          <p className="font-medium text-zinc-200">{row.workoutPlanName}</p>
          <p className="truncate max-w-xs text-xs text-zinc-500">
            {(row.scheduledExercises ?? []).join(', ')}
          </p>
        </div>
      ),
    },
    {
      key: 'duration',
      header: 'Duration / RPE',
      render: (row) => (
        <span className="text-xs text-zinc-400 tabular-nums">
          {row.durationMinutes > 0 ? `${row.durationMinutes} min` : '—'}
          {row.perceivedExertion ? ` • RPE ${row.perceivedExertion}` : ''}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <StatusBadge
          label={WORKOUT_LOG_STATUS_LABELS[row.status]}
          tone={getStatusTone(row.status)}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            onClick={() => setDetailLog(row)}
            title="View workout details"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-red-400 cursor-pointer"
          >
            <Eye className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => openEditModal(row)}
            title="Edit workout log"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
          >
            <Edit2 className="h-4 w-4" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-zinc-400">
            Track completed, missed, excused, and unreported workout sessions across your assigned roster.
          </p>
          <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={openAddModal}>
            Log Workout
          </Button>
        </div>
      ) : (
        <>
          <PageHeader
            title="Workout Logs"
            subtitle="Track completed, missed, excused, and unreported workout sessions with exercise-level details."
            actions={
              <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openAddModal}>
                Log Workout
              </Button>
            }
          />
          {isSample && <SampleDataBanner />}
        </>
      )}

      {user && (user.role === 'trainer' || user.role === 'admin') && (
        <RoleAiAssistantPanel
          role={user.role === 'admin' ? 'admin' : 'trainer'}
          actorUid={user.id}
          actorName={user.name}
          title={
            user.role === 'trainer'
              ? 'Trainer AI Log Assistant'
              : 'Admin Workout Log Overview'
          }
          traineeId={traineeFilter !== 'all' ? traineeFilter : undefined}
          traineeName={
            traineeFilter !== 'all'
              ? trainees.find((t) => t.id === traineeFilter)?.name
              : undefined
          }
          workoutLogs={filteredLogs}
          workoutSchedules={
            traineeFilter !== 'all'
              ? schedules.filter((s) => s.traineeId === traineeFilter)
              : schedules
          }
          totalTrainees={trainees.length}
          activeTrainees={trainees.filter((t) => t.status === 'active').length}
          compact
        />
      )}

      <div className="flex flex-col gap-3 rounded-xl border border-zinc-800 bg-zinc-900/90 p-4 shadow-2xs lg:flex-row lg:items-center lg:justify-between">
        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Search trainee or workout plan..."
          className="w-full lg:max-w-xs"
        />

        <div className="flex flex-wrap items-center gap-2.5">
          {user?.role !== 'trainee' && (
            <FilterDropdown
              label="Trainee"
              value={traineeFilter}
              onChange={setTraineeFilter}
              options={trainees.map((t) => ({ value: t.id, label: t.name }))}
            />
          )}
          <FilterDropdown
            label="Status"
            value={statusFilter}
            onChange={setStatusFilter}
            options={Object.entries(WORKOUT_LOG_STATUS_LABELS).map(([value, label]) => ({
              value,
              label,
            }))}
          />
          <input
            type="date"
            aria-label="Filter by date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="h-9.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-200 focus:border-red-500 focus:outline-none"
          />
          {dateFilter && (
            <Button size="sm" variant="ghost" onClick={() => setDateFilter('')}>
              Clear date
            </Button>
          )}
        </div>
      </div>

      {loading ? (
        <LoadingSkeleton variant="table" rows={6} />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadData()} />
      ) : filteredLogs.length === 0 ? (
        <EmptyState
          title="No workout logs match your filters"
          description="Try clearing your date/status filters or record a new workout log."
          icon={<ClipboardCheck className="h-6 w-6" />}
        />
      ) : (
        <DataTable columns={columns} data={filteredLogs} keyExtractor={(r) => r.id} />
      )}

      {/* Detail Modal */}
      <Modal
        isOpen={Boolean(detailLog)}
        onClose={() => setDetailLog(null)}
        title={detailLog ? `${detailLog.traineeName} — ${formatDate(detailLog.workoutDate)}` : ''}
        size="lg"
      >
        {detailLog && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-zinc-100">{detailLog.workoutPlanName}</span>
              <StatusBadge
                label={WORKOUT_LOG_STATUS_LABELS[detailLog.status]}
                tone={getStatusTone(detailLog.status)}
              />
            </div>

            <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Scheduled &amp; Actual Exercises
              </p>
              {(detailLog.actualDetails ?? []).length > 0 ? (
                <div className="divide-y divide-zinc-800 text-xs">
                  {(detailLog.actualDetails ?? []).map((ex, i) => (
                    <div key={i} className="flex items-center justify-between py-2">
                      <span className="font-medium text-zinc-100">{ex.exerciseName}</span>
                      <span className="text-zinc-400 tabular-nums">
                        {ex.completedSets}/{ex.plannedSets} sets • {ex.actualReps}
                        {ex.weightKg ? ` @ ${ex.weightKg} kg` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-zinc-400">
                  Scheduled: {(detailLog.scheduledExercises ?? []).join(', ')} (No sets logged).
                </p>
              )}
            </div>

            {detailLog.traineeNotes && (
              <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-xs text-zinc-300">
                <strong>Trainee Notes:</strong> {detailLog.traineeNotes}
              </div>
            )}
            {detailLog.trainerNotes && (
              <div className="rounded-lg border border-red-500/25 bg-red-950/25 p-3 text-xs text-red-100">
                <strong>Trainer Notes:</strong> {detailLog.trainerNotes}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Log / Edit Workout Modal */}
      <Modal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingLog ? 'Update Workout Log' : 'Record Workout Log'}
        size="lg"
      >
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Trainee"
              disabled={Boolean(editingLog) || user?.role === 'trainee'}
              options={trainees.map((t) => ({ value: t.id, label: t.name }))}
              error={errors.traineeId?.message}
              required
              {...register('traineeId')}
            />
            <DatePicker
              label="Workout date"
              error={errors.workoutDate?.message}
              required
              {...register('workoutDate')}
            />
            <Select
              label="Workout plan"
              options={plans.map((p) => ({ value: p.id, label: p.name }))}
              error={errors.workoutPlanId?.message}
              required
              {...register('workoutPlanId')}
            />
            {userRole === 'trainee' ? (
              <div className="w-full space-y-1.5">
                <label className="block text-sm font-medium text-zinc-300">
                  Completion status
                </label>
                <div className="flex h-10 items-center justify-between rounded-lg border border-zinc-800 bg-zinc-900 px-3 text-xs text-zinc-400">
                  <StatusBadge
                    label={WORKOUT_LOG_STATUS_LABELS[editingLog ? editingLog.status : 'unreported']}
                    tone={getStatusTone(editingLog ? editingLog.status : 'unreported')}
                  />
                  <span>Synced from Start/Finish</span>
                </div>
              </div>
            ) : (
              <Select
                label="Completion status"
                options={Object.entries(WORKOUT_LOG_STATUS_LABELS).map(([value, label]) => ({
                  value,
                  label,
                }))}
                {...register('status')}
              />
            )}
            <Input
              label="Duration (minutes)"
              type="number"
              error={errors.durationMinutes?.message}
              {...register('durationMinutes')}
            />
            <Input
              label="Perceived Exertion (RPE 1–10)"
              type="number"
              min={1}
              max={10}
              {...register('perceivedExertion')}
            />
          </div>

          <Input
            label="Scheduled exercises (comma-separated)"
            error={errors.scheduledExercisesText?.message}
            required
            {...register('scheduledExercisesText')}
          />

          <Textarea label="Trainee notes" {...register('traineeNotes')} />

          {user?.role !== 'trainee' && (
            <Textarea label="Trainer notes" {...register('trainerNotes')} />
          )}

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={isSubmitting}>
              {editingLog ? 'Save Changes' : 'Save Workout Log'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

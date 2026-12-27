import { zodResolver } from '@hookform/resolvers/zod';
import {
  Edit2,
  Eye,
  Plus,
  UserCheck,
  UserMinus,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { Resolver } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import {
  Avatar,
  Button,
  ConfirmationDialog,
  DataTable,
  DatePicker,
  EmptyState,
  ErrorState,
  FilterDropdown,
  Input,
  LoadingSkeleton,
  Modal,
  PageHeader,
  ProvisionedCredentialsModal,
  SampleDataBanner,
  SearchBar,
  Select,
  StatusBadge,
  Textarea,
  getStatusTone,
  notify,
} from '../../components/ui';
import type { DataTableColumn, ProvisionedCredentials } from '../../components/ui';
import { useAuth } from '../../context/useAuth';
import { traineeService, trainerService } from '../../services/apiService';
import { IS_MOCK_DATA_MODE } from '../../services/firebase';
import type { FitnessGoalType, Gender, Trainee, Trainer } from '../../types';
import {
  FITNESS_GOAL_LABELS,
  formatDate,
  generateTemporaryPassword,
  getTodayIso,
  normalizePhoneNumber,
  sanitizePhoneInput,
  validatePhoneNumber,
} from '../../utils/formatters';

const traineeFormSchema = z.object({
  name: z.string().min(2, 'Full name must be at least 2 characters.'),
  email: z.string().email('Enter a valid email address.'),
  phone: z.string().superRefine((val, ctx) => {
    const err = validatePhoneNumber(val);
    if (err) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: err });
    }
  }),
  dateOfBirth: z.string().min(1, 'Date of birth is required.'),
  gender: z.enum(['male', 'female', 'other', 'prefer_not_to_say']),
  heightCm: z.coerce
    .number()
    .min(100, 'Height must be at least 100 cm.')
    .max(250, 'Height cannot exceed 250 cm.'),
  initialWeightKg: z.coerce
    .number()
    .min(30, 'Weight must be at least 30 kg.')
    .max(300, 'Weight cannot exceed 300 kg.'),
  fitnessGoal: z.enum([
    'fat_loss',
    'muscle_gain',
    'strength',
    'endurance',
    'flexibility',
    'general_fitness',
  ]),
  targetWeightKg: z
    .union([z.coerce.number().min(30).max(300), z.literal(''), z.undefined()])
    .optional(),
  assignedTrainerId: z.string().min(1, 'Please assign a trainer.'),
  startDate: z.string().min(1, 'Start date is required.'),
  goalSummary: z.string().optional(),
  password: z
    .union([z.string().min(8, 'Password must be at least 8 characters.'), z.literal(''), z.undefined()])
    .optional(),
});

type TraineeFormValues = z.infer<typeof traineeFormSchema>;

const PAGE_SIZE = 6;

export function TraineesPage() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSample, setIsSample] = useState(IS_MOCK_DATA_MODE);

  const [trainees, setTrainees] = useState<Trainee[]>([]);
  const [trainers, setTrainers] = useState<Trainer[]>([]);

  // Filters, sorting, pagination
  const [search, setSearch] = useState('');
  const [trainerFilter, setTrainerFilter] = useState('all');
  const [goalFilter, setGoalFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortKey, setSortKey] = useState<string>('startDate');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [editingTrainee, setEditingTrainee] = useState<Trainee | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<Trainee | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [provisionedCreds, setProvisionedCreds] = useState<ProvisionedCredentials | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    setError: setFormError,
    formState: { errors, isSubmitting },
  } = useForm<TraineeFormValues>({
    resolver: zodResolver(traineeFormSchema) as Resolver<TraineeFormValues>,
    mode: 'onBlur',
    reValidateMode: 'onChange',
    defaultValues: {
      gender: 'male',
      fitnessGoal: 'fat_loss',
      startDate: getTodayIso(),
    },
  });

  const phoneField = register('phone');

  const userId = user?.id;
  const userRole = user?.role;

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tRes, trRes] = await Promise.all([traineeService.list(), trainerService.list()]);
      const list =
        userRole === 'trainer'
          ? tRes.data.filter(
              (t) => t.assignedTrainerId === userId || t.trainerId === userId
            )
          : tRes.data;
      setTrainees(list);
      setTrainers(trRes.data);
      setIsSample(tRes.isSampleData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load trainees.');
    } finally {
      setLoading(false);
    }
  }, [userId, userRole]);

  useEffect(() => {
    let active = true;
    Promise.all([traineeService.list(), trainerService.list()])
      .then(([tRes, trRes]) => {
        if (!active) return;
        const list =
          userRole === 'trainer'
            ? tRes.data.filter(
                (t) => t.assignedTrainerId === userId || t.trainerId === userId
              )
            : tRes.data;
        setTrainees(list);
        setTrainers(trRes.data);
        setIsSample(tRes.isSampleData);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load trainees.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId, userRole]);

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = trainees.filter((t) => {
      const matchesSearch =
        !q || t.name.toLowerCase().includes(q) || t.email.toLowerCase().includes(q);
      const matchesTrainer = trainerFilter === 'all' || t.assignedTrainerId === trainerFilter;
      const matchesGoal = goalFilter === 'all' || t.fitnessGoal === goalFilter;
      const matchesStatus = statusFilter === 'all' || t.status === statusFilter;
      return matchesSearch && matchesTrainer && matchesGoal && matchesStatus;
    });

    return [...filtered].sort((a, b) => {
      let valA = '';
      let valB = '';
      if (sortKey === 'name') {
        valA = a.name;
        valB = b.name;
      } else if (sortKey === 'trainer') {
        valA = a.assignedTrainerName ?? '';
        valB = b.assignedTrainerName ?? '';
      } else if (sortKey === 'goal') {
        valA = a.fitnessGoal;
        valB = b.fitnessGoal;
      } else if (sortKey === 'status') {
        valA = a.status;
        valB = b.status;
      } else {
        valA = a.startDate;
        valB = b.startDate;
      }
      const cmp = valA.localeCompare(valB);
      return sortDirection === 'asc' ? cmp : -cmp;
    });
  }, [trainees, search, trainerFilter, goalFilter, statusFilter, sortKey, sortDirection]);

  const paginatedData = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filteredAndSorted.slice(start, start + PAGE_SIZE);
  }, [filteredAndSorted, page]);

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDirection('asc');
    }
  };

  const openAddModal = () => {
    setEditingTrainee(null);
    reset({
      name: '',
      email: '',
      phone: '',
      dateOfBirth: '1995-01-01',
      gender: 'male',
      heightCm: 175,
      initialWeightKg: 75,
      fitnessGoal: 'fat_loss',
      targetWeightKg: undefined,
      assignedTrainerId:
        user?.role === 'trainer' ? user.id : trainers.find((t) => t.status === 'active')?.id ?? '',
      startDate: getTodayIso(),
      goalSummary: '',
      password: '',
    });
    setFormOpen(true);
  };

  const openEditModal = (t: Trainee) => {
    setEditingTrainee(t);
    reset({
      name: t.name,
      email: t.email,
      phone: sanitizePhoneInput(t.phone ?? ''),
      dateOfBirth: t.dateOfBirth,
      gender: t.gender,
      heightCm: t.heightCm,
      initialWeightKg: t.initialWeightKg,
      fitnessGoal: t.fitnessGoal,
      targetWeightKg: t.targetWeightKg,
      assignedTrainerId: t.assignedTrainerId,
      startDate: t.startDate,
      goalSummary: t.goalSummary ?? '',
    });
    setFormOpen(true);
  };

  const onSubmitTrainee = async (values: TraineeFormValues) => {
    try {
      const targetWeight =
        values.targetWeightKg === '' || values.targetWeightKg === undefined
          ? undefined
          : Number(values.targetWeightKg);

      const normalizedEmail = values.email.trim().toLowerCase();
      const normalizedPhone = normalizePhoneNumber(values.phone);

      const duplicatePhone = normalizedPhone
        ? trainees.find(
            (t) =>
              t.id !== editingTrainee?.id &&
              normalizePhoneNumber(t.phone ?? '') === normalizedPhone
          )
        : undefined;
      if (duplicatePhone) {
        const message = `This phone number is already registered to ${duplicatePhone.name}.`;
        setFormError('phone', { type: 'manual', message });
        notify.error('Duplicate phone number', message);
        return;
      }

      if (editingTrainee) {
        const res = await traineeService.update(editingTrainee.id, {
          name: values.name.trim(),
          email: normalizedEmail,
          phone: normalizedPhone,
          dateOfBirth: values.dateOfBirth,
          gender: values.gender as Gender,
          heightCm: values.heightCm,
          initialWeightKg: values.initialWeightKg,
          fitnessGoal: values.fitnessGoal as FitnessGoalType,
          targetWeightKg: targetWeight,
          assignedTrainerId: values.assignedTrainerId,
          trainerId: values.assignedTrainerId,
          startDate: values.startDate,
          goalSummary: values.goalSummary,
        });
        setTrainees((prev) => prev.map((item) => (item.id === res.data.id ? res.data : item)));
        notify.success('Trainee updated', `${res.data.name}'s profile has been saved.`);
      } else {
        const initialPassword =
          !IS_MOCK_DATA_MODE
            ? values.password?.trim() || generateTemporaryPassword()
            : undefined;
        const res = await traineeService.create({
          name: values.name.trim(),
          email: normalizedEmail,
          phone: normalizedPhone,
          dateOfBirth: values.dateOfBirth,
          gender: values.gender as Gender,
          heightCm: values.heightCm,
          initialWeightKg: values.initialWeightKg,
          fitnessGoal: values.fitnessGoal as FitnessGoalType,
          targetWeightKg: targetWeight,
          assignedTrainerId: values.assignedTrainerId,
          trainerId: values.assignedTrainerId,
          startDate: values.startDate,
          goalSummary: values.goalSummary,
          ...(initialPassword ? { password: initialPassword } : {}),
        });
        setTrainees((prev) => [res.data, ...prev]);
        notify.success('Trainee added', `${res.data.name} has been enrolled.`);
        if (initialPassword) {
          setProvisionedCreds({
            name: res.data.name,
            email: res.data.email,
            password: initialPassword,
            roleLabel: 'Trainee',
          });
        }
      }
      setFormOpen(false);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to save trainee.');
    }
  };

  const handleConfirmToggleStatus = async () => {
    if (!confirmTarget) return;
    setConfirmLoading(true);
    try {
      const nextStatus = confirmTarget.status === 'active' ? 'inactive' : 'active';
      const res = await traineeService.setStatus(confirmTarget.id, nextStatus);
      setTrainees((prev) => prev.map((t) => (t.id === res.data.id ? res.data : t)));
      notify.success(
        nextStatus === 'inactive' ? 'Trainee deactivated' : 'Trainee reactivated',
        `${res.data.name} is now ${nextStatus}.`
      );
      setConfirmTarget(null);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Status update failed.');
    } finally {
      setConfirmLoading(false);
    }
  };

  const columns: DataTableColumn<Trainee>[] = [
    {
      key: 'name',
      header: 'Trainee',
      sortable: true,
      render: (row) => (
        <div className="flex items-center gap-3">
          <Avatar name={row.name} size="sm" />
          <div>
            <Link
              to={`/trainees/${row.id}`}
              className="font-semibold text-zinc-100 hover:text-red-400"
            >
              {row.name}
            </Link>
            <p className="text-xs text-zinc-400">
              {row.currentWeightKg} kg {row.targetWeightKg ? `→ ${row.targetWeightKg} kg` : ''}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'email',
      header: 'Email',
      render: (row) => <span className="text-zinc-300">{row.email}</span>,
    },
    {
      key: 'trainer',
      header: 'Assigned Trainer',
      sortable: true,
      render: (row) => <span className="font-medium text-zinc-200">{row.assignedTrainerName}</span>,
    },
    {
      key: 'goal',
      header: 'Fitness Goal',
      sortable: true,
      render: (row) => (
        <StatusBadge label={FITNESS_GOAL_LABELS[row.fitnessGoal]} tone="indigo" dot={false} />
      ),
    },
    {
      key: 'startDate',
      header: 'Start Date',
      sortable: true,
      render: (row) => <span className="tabular-nums text-zinc-400">{formatDate(row.startDate)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      render: (row) => (
        <StatusBadge
          label={row.status === 'active' ? 'Active' : 'Inactive'}
          tone={getStatusTone(row.status)}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="inline-flex items-center justify-end gap-1">
          <Link
            to={`/trainees/${row.id}`}
            title="View trainee details"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-red-400"
          >
            <Eye className="h-4 w-4" />
          </Link>
          <button
            type="button"
            onClick={() => openEditModal(row)}
            title="Edit trainee"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
          >
            <Edit2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setConfirmTarget(row)}
            title={row.status === 'active' ? 'Deactivate trainee' : 'Reactivate trainee'}
            className={`rounded-lg p-1.5 cursor-pointer ${
              row.status === 'active'
                ? 'text-zinc-400 hover:bg-red-500/15 hover:text-red-400'
                : 'text-zinc-400 hover:bg-emerald-500/15 hover:text-emerald-400'
            }`}
          >
            {row.status === 'active' ? (
              <UserMinus className="h-4 w-4" />
            ) : (
              <UserCheck className="h-4 w-4" />
            )}
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Trainees"
        subtitle="Manage trainee enrollments, trainer assignments, goals, and active coaching status."
        actions={
          <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openAddModal}>
            Add Trainee
          </Button>
        }
      />

      {isSample && <SampleDataBanner />}

      {/* Filter Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-zinc-800 bg-zinc-900/90 p-4 shadow-2xs lg:flex-row lg:items-center lg:justify-between">
        <SearchBar
          value={search}
          onChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          placeholder="Search by trainee name or email..."
          className="w-full lg:max-w-xs"
        />

        <div className="flex flex-wrap items-center gap-2.5">
          {user?.role === 'admin' && (
            <FilterDropdown
              label="Trainer"
              value={trainerFilter}
              onChange={(val) => {
                setTrainerFilter(val);
                setPage(1);
              }}
              options={trainers.map((tr) => ({ value: tr.id, label: tr.name }))}
            />
          )}
          <FilterDropdown
            label="Goal"
            value={goalFilter}
            onChange={(val) => {
              setGoalFilter(val);
              setPage(1);
            }}
            options={Object.entries(FITNESS_GOAL_LABELS).map(([value, label]) => ({
              value,
              label,
            }))}
          />
          <FilterDropdown
            label="Status"
            value={statusFilter}
            onChange={(val) => {
              setStatusFilter(val);
              setPage(1);
            }}
            options={[
              { value: 'active', label: 'Active' },
              { value: 'inactive', label: 'Inactive' },
            ]}
          />
        </div>
      </div>

      {/* Table / Loading / Empty / Error */}
      {loading ? (
        <LoadingSkeleton variant="table" rows={6} />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadData()} />
      ) : filteredAndSorted.length === 0 ? (
        <EmptyState
          title="No matching trainees found"
          description="Adjust your search or filters, or enroll a new trainee."
          icon={<Users className="h-6 w-6" />}
          action={
            <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={openAddModal}>
              Add Trainee
            </Button>
          }
        />
      ) : (
        <DataTable
          columns={columns}
          data={paginatedData}
          keyExtractor={(row) => row.id}
          sortKey={sortKey}
          sortDirection={sortDirection}
          onSort={handleSort}
          page={page}
          pageSize={PAGE_SIZE}
          totalItems={filteredAndSorted.length}
          onPageChange={setPage}
        />
      )}

      {/* Add / Edit Trainee Modal */}
      <Modal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingTrainee ? `Edit Trainee — ${editingTrainee.name}` : 'Add New Trainee'}
        description="Complete personal metrics, fitness goal, and trainer assignment."
        size="lg"
      >
        <form onSubmit={handleSubmit(onSubmitTrainee)} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Full name"
              placeholder="e.g. Jordan Rivera"
              error={errors.name?.message}
              required
              {...register('name')}
            />
            <Input
              label="Email address"
              type="email"
              placeholder="jordan@example.com"
              error={errors.email?.message}
              required
              {...register('email')}
            />
            <Input
              label="Phone number"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={22}
              placeholder="+1 (415) 555-0192"
              hint="10 digits local, or + followed by up to 15 digits (E.164)."
              error={errors.phone?.message}
              required
              {...phoneField}
              onChange={(e) => {
                const cleaned = sanitizePhoneInput(e.target.value);
                e.target.value = cleaned;
                setValue('phone', cleaned, { shouldDirty: true, shouldValidate: true });
              }}
              onPaste={(e) => {
                e.preventDefault();
                const inputEl = e.currentTarget;
                const current = inputEl.value;
                const start = inputEl.selectionStart ?? current.length;
                const end = inputEl.selectionEnd ?? current.length;
                const pasted = e.clipboardData.getData('text');
                const combined = `${current.slice(0, start)}${pasted}${current.slice(end)}`;
                const cleaned = sanitizePhoneInput(combined);
                inputEl.value = cleaned;
                setValue('phone', cleaned, { shouldDirty: true, shouldValidate: true });
              }}
            />
            <DatePicker
              label="Date of birth"
              error={errors.dateOfBirth?.message}
              required
              {...register('dateOfBirth')}
            />
            <Select
              label="Gender"
              options={[
                { value: 'male', label: 'Male' },
                { value: 'female', label: 'Female' },
                { value: 'other', label: 'Other' },
                { value: 'prefer_not_to_say', label: 'Prefer not to say' },
              ]}
              error={errors.gender?.message}
              required
              {...register('gender')}
            />
            <Select
              label="Assigned trainer"
              placeholder="Select a trainer"
              options={trainers
                .filter((tr) => tr.status === 'active')
                .map((tr) => ({ value: tr.id, label: `${tr.name} (${tr.specialization})` }))}
              error={errors.assignedTrainerId?.message}
              required
              {...register('assignedTrainerId')}
            />
            <Input
              label="Height (cm)"
              type="number"
              step="0.1"
              error={errors.heightCm?.message}
              required
              {...register('heightCm')}
            />
            <Input
              label="Initial weight (kg)"
              type="number"
              step="0.1"
              error={errors.initialWeightKg?.message}
              required
              {...register('initialWeightKg')}
            />
            <Select
              label="Fitness goal"
              options={Object.entries(FITNESS_GOAL_LABELS).map(([value, label]) => ({
                value,
                label,
              }))}
              error={errors.fitnessGoal?.message}
              required
              {...register('fitnessGoal')}
            />
            <Input
              label="Target weight (kg)"
              type="number"
              step="0.1"
              placeholder="Optional"
              error={errors.targetWeightKg?.message}
              {...register('targetWeightKg')}
            />
            <DatePicker
              label="Program start date"
              error={errors.startDate?.message}
              required
              {...register('startDate')}
            />
            {!editingTrainee && !IS_MOCK_DATA_MODE && (
              <Input
                label="Initial Firebase password (optional)"
                type="password"
                placeholder="Auto-generated if left blank (min 8 chars)"
                error={errors.password?.message}
                {...register('password')}
              />
            )}
          </div>

          <Textarea
            label="Goal notes / summary"
            placeholder="Specific milestones, preferences, or coaching notes..."
            {...register('goalSummary')}
          />

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Button variant="outline" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={isSubmitting}>
              {editingTrainee ? 'Save Changes' : 'Enroll Trainee'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Deactivate / Reactivate Confirmation */}
      <ConfirmationDialog
        isOpen={Boolean(confirmTarget)}
        onClose={() => setConfirmTarget(null)}
        onConfirm={() => void handleConfirmToggleStatus()}
        title={
          confirmTarget?.status === 'active' ? 'Deactivate Trainee' : 'Reactivate Trainee'
        }
        message={
          confirmTarget?.status === 'active'
            ? `Are you sure you want to deactivate ${confirmTarget.name}? Historical logs and measurements remain preserved, but new sessions will be paused.`
            : `Reactivate ${confirmTarget?.name}'s coaching profile so they appear in active rosters?`
        }
        confirmLabel={confirmTarget?.status === 'active' ? 'Deactivate' : 'Reactivate'}
        variant={confirmTarget?.status === 'active' ? 'danger' : 'primary'}
        isLoading={confirmLoading}
      />

      <ProvisionedCredentialsModal
        credentials={provisionedCreds}
        onClose={() => setProvisionedCreds(null)}
      />
    </div>
  );
}

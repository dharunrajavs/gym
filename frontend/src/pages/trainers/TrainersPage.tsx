import { zodResolver } from '@hookform/resolvers/zod';
import { Award, Edit2, Plus, UserCheck, UserMinus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { Resolver } from 'react-hook-form';
import { z } from 'zod';
import {
  Avatar,
  Button,
  Card,
  ConfirmationDialog,
  EmptyState,
  ErrorState,
  Input,
  LoadingSkeleton,
  Modal,
  PageHeader,
  ProgressBar,
  ProvisionedCredentialsModal,
  SampleDataBanner,
  SearchBar,
  StatusBadge,
  Textarea,
  getStatusTone,
  notify,
} from '../../components/ui';
import type { ProvisionedCredentials } from '../../components/ui';
import { traineeService, trainerService } from '../../services/apiService';
import { IS_MOCK_DATA_MODE } from '../../services/firebase';
import type { Trainee, Trainer } from '../../types';
import { generateTemporaryPassword } from '../../utils/formatters';

const trainerSchema = z.object({
  name: z.string().min(2, 'Full name is required.'),
  email: z.string().email('Valid email is required.'),
  phone: z.string().min(7, 'Phone number is required.'),
  specialization: z.string().min(2, 'Specialization is required.'),
  certifications: z.string().min(2, 'Enter at least one certification.'),
  yearsExperience: z.coerce.number().min(0).max(50),
  maxTrainees: z.coerce.number().min(1).max(100),
  bio: z.string().optional(),
  password: z
    .union([z.string().min(8, 'Password must be at least 8 characters.'), z.literal(''), z.undefined()])
    .optional(),
});

type TrainerFormValues = z.infer<typeof trainerSchema>;

export function TrainersPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSample, setIsSample] = useState(true);

  const [trainers, setTrainers] = useState<Trainer[]>([]);
  const [trainees, setTrainees] = useState<Trainee[]>([]);
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Trainer | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<Trainer | null>(null);
  const [provisionedCreds, setProvisionedCreds] = useState<ProvisionedCredentials | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<TrainerFormValues>({
    resolver: zodResolver(trainerSchema) as Resolver<TrainerFormValues>,
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [trRes, tRes] = await Promise.all([trainerService.list(), traineeService.list()]);
      setTrainers(trRes.data);
      setTrainees(tRes.data);
      setIsSample(trRes.isSampleData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load trainers.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([trainerService.list(), traineeService.list()])
      .then(([trRes, tRes]) => {
        if (!active) return;
        setTrainers(trRes.data);
        setTrainees(tRes.data);
        setIsSample(trRes.isSampleData);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load trainers.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trainers.filter(
      (t) =>
        !q ||
        t.name.toLowerCase().includes(q) ||
        t.specialization.toLowerCase().includes(q) ||
        t.email.toLowerCase().includes(q)
    );
  }, [trainers, search]);

  const openAdd = () => {
    setEditing(null);
    reset({
      name: '',
      email: '',
      phone: '',
      specialization: '',
      certifications: 'NASM-CPT',
      yearsExperience: 3,
      maxTrainees: 15,
      bio: '',
      password: '',
    });
    setModalOpen(true);
  };

  const openEdit = (t: Trainer) => {
    setEditing(t);
    reset({
      name: t.name,
      email: t.email,
      phone: t.phone ?? '',
      specialization: t.specialization,
      certifications: t.certifications.join(', '),
      yearsExperience: t.yearsExperience,
      maxTrainees: t.maxTrainees,
      bio: t.bio ?? '',
    });
    setModalOpen(true);
  };

  const onSubmit = async (values: TrainerFormValues) => {
    const certs = values.certifications
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      if (editing) {
        const res = await trainerService.update(editing.id, {
          name: values.name,
          email: values.email,
          phone: values.phone,
          specialization: values.specialization,
          certifications: certs,
          yearsExperience: values.yearsExperience,
          maxTrainees: values.maxTrainees,
          bio: values.bio,
        });
        setTrainers((prev) => prev.map((tr) => (tr.id === res.data.id ? res.data : tr)));
        notify.success('Trainer profile updated');
      } else {
        const initialPassword =
          !IS_MOCK_DATA_MODE
            ? values.password?.trim() || generateTemporaryPassword()
            : undefined;
        const res = await trainerService.create({
          name: values.name,
          email: values.email,
          phone: values.phone,
          status: 'active',
          specialization: values.specialization,
          certifications: certs,
          yearsExperience: values.yearsExperience,
          maxTrainees: values.maxTrainees,
          bio: values.bio,
          ...(initialPassword ? { password: initialPassword } : {}),
        });
        setTrainers((prev) => [res.data, ...prev]);
        notify.success('Trainer added to directory');
        if (initialPassword) {
          setProvisionedCreds({
            name: res.data.name,
            email: res.data.email,
            password: initialPassword,
            roleLabel: 'Trainer',
          });
        }
      }
      setModalOpen(false);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to save trainer.');
    }
  };

  const toggleStatus = async () => {
    if (!confirmTarget) return;
    const next = confirmTarget.status === 'active' ? 'inactive' : 'active';
    const res = await trainerService.update(confirmTarget.id, { status: next });
    setTrainers((prev) => prev.map((t) => (t.id === res.data.id ? res.data : t)));
    notify.success(`Trainer marked as ${next}`);
    setConfirmTarget(null);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Trainers Directory"
        subtitle="Administrator-only roster of coaching staff, certifications, and trainee capacity."
        actions={
          <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openAdd}>
            Add Trainer
          </Button>
        }
      />

      {isSample && <SampleDataBanner />}

      <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900/90 p-4 shadow-2xs">
        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Search trainers by name, email, or specialty..."
          className="w-full max-w-sm"
        />
        <span className="hidden sm:inline text-xs text-zinc-400">
          {filtered.length} coach{filtered.length === 1 ? '' : 'es'}
        </span>
      </div>

      {loading ? (
        <LoadingSkeleton variant="cards" />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadData()} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No trainers found"
          description="Try another search query or add a new trainer."
          icon={<UserCheck className="h-6 w-6" />}
        />
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {filtered.map((trainer) => {
            const assignedCount = trainees.filter(
              (t) => t.assignedTrainerId === trainer.id && t.status === 'active'
            ).length;
            return (
              <Card key={trainer.id}>
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <Avatar name={trainer.name} size="lg" />
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-semibold text-zinc-100">{trainer.name}</h3>
                        <StatusBadge
                          label={trainer.status === 'active' ? 'Active' : 'Inactive'}
                          tone={getStatusTone(trainer.status)}
                        />
                      </div>
                      <p className="text-xs font-medium text-red-400">
                        {trainer.specialization}
                      </p>
                      <p className="text-xs text-zinc-400">
                        {trainer.email} • {trainer.yearsExperience} yrs exp
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(trainer)}
                      aria-label={`Edit ${trainer.name}`}
                      className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
                    >
                      <Edit2 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmTarget(trainer)}
                      aria-label={`Toggle status for ${trainer.name}`}
                      className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
                    >
                      {trainer.status === 'active' ? (
                        <UserMinus className="h-4 w-4 text-red-400" />
                      ) : (
                        <UserCheck className="h-4 w-4 text-emerald-400" />
                      )}
                    </button>
                  </div>
                </div>

                {trainer.bio && (
                  <p className="mt-3 text-xs leading-relaxed text-zinc-400">{trainer.bio}</p>
                )}

                <div className="mt-4 flex flex-wrap gap-1.5">
                  {trainer.certifications.map((cert) => (
                    <span
                      key={cert}
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[11px] font-medium text-zinc-300"
                    >
                      <Award className="h-3 w-3 text-red-400" />
                      {cert}
                    </span>
                  ))}
                </div>

                <div className="mt-4 border-t border-zinc-800 pt-3">
                  <ProgressBar
                    label={`Caseload (${assignedCount} / ${trainer.maxTrainees} active trainees)`}
                    value={assignedCount}
                    max={trainer.maxTrainees}
                    tone={assignedCount >= trainer.maxTrainees ? 'warning' : 'indigo'}
                    size="sm"
                  />
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Trainer — ${editing.name}` : 'Add New Trainer'}
        size="lg"
      >
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Full name"
              error={errors.name?.message}
              required
              {...register('name')}
            />
            <Input
              label="Email"
              type="email"
              error={errors.email?.message}
              required
              {...register('email')}
            />
            <Input
              label="Phone"
              error={errors.phone?.message}
              required
              {...register('phone')}
            />
            <Input
              label="Specialization"
              placeholder="e.g. Strength & Conditioning"
              error={errors.specialization?.message}
              required
              {...register('specialization')}
            />
            <Input
              label="Years of experience"
              type="number"
              error={errors.yearsExperience?.message}
              required
              {...register('yearsExperience')}
            />
            <Input
              label="Max active trainees"
              type="number"
              error={errors.maxTrainees?.message}
              required
              {...register('maxTrainees')}
            />
          </div>
          <Input
            label="Certifications (comma-separated)"
            placeholder="CSCS, NASM-CPT, Precision Nutrition L1"
            error={errors.certifications?.message}
            required
            {...register('certifications')}
          />
          <Textarea label="Coach Bio" {...register('bio')} />
          {!editing && !IS_MOCK_DATA_MODE && (
            <Input
              label="Initial Firebase password (optional)"
              type="password"
              placeholder="Auto-generated if left blank (min 8 chars)"
              error={errors.password?.message}
              {...register('password')}
            />
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={isSubmitting}>
              {editing ? 'Save Trainer' : 'Add Trainer'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmationDialog
        isOpen={Boolean(confirmTarget)}
        onClose={() => setConfirmTarget(null)}
        onConfirm={() => void toggleStatus()}
        title={confirmTarget?.status === 'active' ? 'Deactivate Trainer' : 'Activate Trainer'}
        message={`Change ${confirmTarget?.name}'s coaching status to ${
          confirmTarget?.status === 'active' ? 'inactive' : 'active'
        }?`}
        confirmLabel="Confirm"
        variant={confirmTarget?.status === 'active' ? 'danger' : 'primary'}
      />

      <ProvisionedCredentialsModal
        credentials={provisionedCreds}
        onClose={() => setProvisionedCreds(null)}
      />
    </div>
  );
}

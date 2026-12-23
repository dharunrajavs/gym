import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowDownRight, ArrowUpRight, Edit2, Plus, Ruler } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import type { Resolver } from 'react-hook-form';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { z } from 'zod';
import {
  Button,
  Card,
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
  Select,
  StatCard,
  StatusBadge,
  Textarea,
  notify,
} from '../../components/ui';
import type { DataTableColumn } from '../../components/ui';
import { useAuth } from '../../context/useAuth';
import { measurementService, traineeService } from '../../services/apiService';
import type { BodyMeasurement, Trainee } from '../../types';
import { calculateBmi, formatDate, getBmiCategory, getTodayIso } from '../../utils/formatters';

const measurementSchema = z.object({
  traineeId: z.string().min(1, 'Select a trainee.'),
  measurementDate: z.string().min(1, 'Date is required.'),
  heightCm: z.coerce
    .number()
    .min(100, 'Height must be 100–250 cm.')
    .max(250, 'Height must be 100–250 cm.'),
  weightKg: z.coerce
    .number()
    .min(30, 'Weight must be 30–300 kg.')
    .max(300, 'Weight must be 30–300 kg.'),
  waistCm: z.coerce
    .number()
    .min(40, 'Waist must be 40–200 cm.')
    .max(200, 'Waist must be 40–200 cm.'),
  chestCm: z.coerce
    .number()
    .min(50, 'Chest must be 50–200 cm.')
    .max(200, 'Chest must be 50–200 cm.'),
  hipCm: z.coerce
    .number()
    .min(50, 'Hip must be 50–200 cm.')
    .max(200, 'Hip must be 50–200 cm.'),
  bodyFatPct: z
    .union([z.coerce.number().min(3).max(60), z.literal(''), z.undefined()])
    .optional(),
  notes: z.string().optional(),
});

type MeasurementFormValues = z.infer<typeof measurementSchema>;

export function MeasurementsPage() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSample, setIsSample] = useState(true);

  const [measurements, setMeasurements] = useState<BodyMeasurement[]>([]);
  const [trainees, setTrainees] = useState<Trainee[]>([]);
  const [selectedTraineeId, setSelectedTraineeId] = useState<string>('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<BodyMeasurement | null>(null);

  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<MeasurementFormValues>({
    resolver: zodResolver(measurementSchema) as Resolver<MeasurementFormValues>,
  });

  const watchedWeightRaw = useWatch({ control, name: 'weightKg' });
  const watchedHeightRaw = useWatch({ control, name: 'heightCm' });
  const watchedWeight = Number(watchedWeightRaw || 0);
  const watchedHeight = Number(watchedHeightRaw || 0);
  const previewBmi = calculateBmi(watchedWeight, watchedHeight);

  const userId = user?.id;
  const userRole = user?.role;

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [mRes, tRes] = await Promise.all([
        measurementService.list(userRole === 'trainee' ? userId : undefined),
        traineeService.list(),
      ]);
      const visibleTrainees =
        userRole === 'trainer'
          ? tRes.data.filter((t) => t.assignedTrainerId === userId)
          : tRes.data;

      setTrainees(visibleTrainees);
      if (userRole === 'trainee' && userId) {
        setSelectedTraineeId(userId);
        setMeasurements(mRes.data);
      } else {
        const defaultId = visibleTrainees[0]?.id ?? 'all';
        setSelectedTraineeId((prev) => (prev === 'all' ? defaultId : prev));
        setMeasurements(
          userRole === 'trainer'
            ? mRes.data.filter((m) =>
                visibleTrainees.some((vt) => vt.id === m.traineeId)
              )
            : mRes.data
        );
      }
      setIsSample(mRes.isSampleData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load measurements.');
    } finally {
      setLoading(false);
    }
  }, [userId, userRole]);

  useEffect(() => {
    let active = true;
    Promise.all([
      measurementService.list(userRole === 'trainee' ? userId : undefined),
      traineeService.list(),
    ])
      .then(([mRes, tRes]) => {
        if (!active) return;
        const visibleTrainees =
          userRole === 'trainer'
            ? tRes.data.filter((t) => t.assignedTrainerId === userId)
            : tRes.data;
        setTrainees(visibleTrainees);
        if (userRole === 'trainee' && userId) {
          setSelectedTraineeId(userId);
          setMeasurements(mRes.data);
        } else {
          const defaultId = visibleTrainees[0]?.id ?? 'all';
          setSelectedTraineeId((prev) => (prev === 'all' ? defaultId : prev));
          setMeasurements(
            userRole === 'trainer'
              ? mRes.data.filter((m) =>
                  visibleTrainees.some((vt) => vt.id === m.traineeId)
                )
              : mRes.data
          );
        }
        setIsSample(mRes.isSampleData);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load measurements.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId, userRole]);

  const filteredRecords = useMemo(() => {
    const list =
      selectedTraineeId === 'all'
        ? measurements
        : measurements.filter((m) => m.traineeId === selectedTraineeId);
    return [...list].sort((a, b) => b.measurementDate.localeCompare(a.measurementDate));
  }, [measurements, selectedTraineeId]);

  const currentRecord = filteredRecords[0] ?? null;
  const previousRecord = filteredRecords[1] ?? null;

  const trendData = useMemo(() => {
    if (selectedTraineeId === 'all') return [];
    return [...filteredRecords]
      .sort((a, b) => a.measurementDate.localeCompare(b.measurementDate))
      .map((m) => ({
        date: formatDate(m.measurementDate, 'MMM d'),
        weightKg: m.weightKg,
        waistCm: m.waistCm,
        bodyFatPct: m.bodyFatPct,
      }));
  }, [filteredRecords, selectedTraineeId]);

  const openAddModal = () => {
    setEditingRecord(null);
    const activeTrainee =
      trainees.find((t) => t.id === selectedTraineeId) ?? trainees[0];
    reset({
      traineeId: activeTrainee?.id ?? user?.id ?? '',
      measurementDate: getTodayIso(),
      heightCm: activeTrainee?.heightCm ?? 175,
      weightKg: activeTrainee?.currentWeightKg ?? 75,
      waistCm: currentRecord?.waistCm ?? 82,
      chestCm: currentRecord?.chestCm ?? 98,
      hipCm: currentRecord?.hipCm ?? 95,
      bodyFatPct: currentRecord?.bodyFatPct ?? '',
      notes: '',
    });
    setFormOpen(true);
  };

  const openEditModal = (rec: BodyMeasurement) => {
    setEditingRecord(rec);
    reset({
      traineeId: rec.traineeId,
      measurementDate: rec.measurementDate,
      heightCm: rec.heightCm,
      weightKg: rec.weightKg,
      waistCm: rec.waistCm,
      chestCm: rec.chestCm,
      hipCm: rec.hipCm,
      bodyFatPct: rec.bodyFatPct ?? '',
      notes: rec.notes ?? '',
    });
    setFormOpen(true);
  };

  const onSubmit = async (values: MeasurementFormValues) => {
    const trainee = trainees.find((t) => t.id === values.traineeId);
    const bodyFat =
      values.bodyFatPct === '' || values.bodyFatPct === undefined
        ? undefined
        : Number(values.bodyFatPct);

    try {
      if (editingRecord) {
        const res = await measurementService.update(editingRecord.id, {
          measurementDate: values.measurementDate,
          heightCm: values.heightCm,
          weightKg: values.weightKg,
          waistCm: values.waistCm,
          chestCm: values.chestCm,
          hipCm: values.hipCm,
          bodyFatPct: bodyFat,
          notes: values.notes,
        });
        setMeasurements((prev) => prev.map((m) => (m.id === res.data.id ? res.data : m)));
        notify.success('Measurement updated', `BMI recalculated: ${res.data.bmi}`);
      } else {
        const res = await measurementService.create({
          traineeId: values.traineeId,
          traineeName: trainee?.name ?? user?.name ?? 'Trainee',
          recordedById: user?.id ?? 'system',
          recordedByName: user?.name ?? 'User',
          measurementDate: values.measurementDate,
          heightCm: values.heightCm,
          weightKg: values.weightKg,
          waistCm: values.waistCm,
          chestCm: values.chestCm,
          hipCm: values.hipCm,
          bodyFatPct: bodyFat,
          notes: values.notes,
        });
        setMeasurements((prev) => [res.data, ...prev]);
        notify.success('Measurement recorded', `BMI: ${res.data.bmi}`);
      }
      setFormOpen(false);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to save measurement.');
    }
  };

  const canEditRecord = (rec: BodyMeasurement) => {
    if (user?.role === 'admin' || user?.role === 'trainer') return true;
    return rec.recordedById === user?.id;
  };

  const deltaLabel = (curr: number, prev: number | undefined, unit: string) => {
    if (prev === undefined) return 'No prior baseline';
    const diff = Number((curr - prev).toFixed(1));
    if (diff === 0) return `0.0 ${unit} vs previous`;
    return `${diff > 0 ? '+' : ''}${diff} ${unit} vs previous`;
  };

  const columns: DataTableColumn<BodyMeasurement>[] = [
    {
      key: 'date',
      header: 'Date',
      render: (row) => (
        <span className="font-semibold text-zinc-100 tabular-nums">
          {formatDate(row.measurementDate)}
        </span>
      ),
    },
    {
      key: 'trainee',
      header: 'Trainee',
      render: (row) => <span className="text-zinc-300">{row.traineeName}</span>,
    },
    {
      key: 'weight',
      header: 'Weight',
      render: (row) => <span className="font-medium tabular-nums">{row.weightKg} kg</span>,
    },
    {
      key: 'bmi',
      header: 'BMI',
      render: (row) => {
        const cat = getBmiCategory(row.bmi);
        return (
          <div className="flex items-center gap-2">
            <span className="font-semibold tabular-nums">{row.bmi}</span>
            <StatusBadge label={cat.label} tone={cat.tone} dot={false} />
          </div>
        );
      },
    },
    {
      key: 'circumference',
      header: 'Waist / Chest / Hip (cm)',
      render: (row) => (
        <span className="text-xs text-zinc-400 tabular-nums">
          {row.waistCm} / {row.chestCm} / {row.hipCm} cm
        </span>
      ),
    },
    {
      key: 'bodyFat',
      header: 'Body Fat',
      render: (row) => (
        <span className="tabular-nums text-zinc-400">
          {row.bodyFatPct !== undefined ? `${row.bodyFatPct}%` : '—'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) =>
        canEditRecord(row) ? (
          <button
            type="button"
            onClick={() => openEditModal(row)}
            title="Edit measurement"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
          >
            <Edit2 className="h-4 w-4" />
          </button>
        ) : (
          <span className="text-[11px] text-zinc-500">Coach entry</span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Body Measurements"
        subtitle="Track metric weight, height, auto-calculated BMI, circumferences, and body composition shifts."
        actions={
          <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openAddModal}>
            Add Measurement
          </Button>
        }
      />

      {isSample && <SampleDataBanner />}

      {user?.role !== 'trainee' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/90 p-4 shadow-2xs">
          <FilterDropdown
            label="Trainee"
            value={selectedTraineeId}
            onChange={setSelectedTraineeId}
            allLabel="All Trainees"
            options={trainees.map((t) => ({ value: t.id, label: t.name }))}
          />
          <span className="text-xs text-zinc-400">
            Select an individual trainee to view previous-vs-current deltas and trend charts.
          </span>
        </div>
      )}

      {/* Previous vs Current Comparison Cards */}
      {selectedTraineeId !== 'all' && currentRecord && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            title="Current Weight"
            value={`${currentRecord.weightKg} kg`}
            subtitle={deltaLabel(currentRecord.weightKg, previousRecord?.weightKg, 'kg')}
            icon={
              previousRecord && currentRecord.weightKg <= previousRecord.weightKg ? (
                <ArrowDownRight className="h-5 w-5" />
              ) : (
                <ArrowUpRight className="h-5 w-5" />
              )
            }
            tone="indigo"
          />
          <StatCard
            title="Calculated BMI"
            value={currentRecord.bmi}
            subtitle={`Category: ${getBmiCategory(currentRecord.bmi).label}`}
            tone="slate"
          />
          <StatCard
            title="Waist Circumference"
            value={`${currentRecord.waistCm} cm`}
            subtitle={deltaLabel(currentRecord.waistCm, previousRecord?.waistCm, 'cm')}
            tone="success"
          />
          <StatCard
            title="Body Fat %"
            value={currentRecord.bodyFatPct !== undefined ? `${currentRecord.bodyFatPct}%` : '—'}
            subtitle={
              currentRecord.bodyFatPct !== undefined && previousRecord?.bodyFatPct !== undefined
                ? deltaLabel(currentRecord.bodyFatPct, previousRecord.bodyFatPct, '%')
                : 'Optional metric'
            }
            tone="warning"
          />
        </div>
      )}

      {/* Measurement Trends Chart */}
      {selectedTraineeId !== 'all' && trendData.length >= 2 && (
        <Card
          title={isSample ? 'Measurement Trends (Sample)' : 'Measurement Trends'}
          description="Chronological progression in kg and cm"
        >
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trendData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#a1a1aa' }} />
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
                <Line
                  type="monotone"
                  dataKey="weightKg"
                  name="Weight (kg)"
                  stroke="#ef4444"
                  strokeWidth={2.5}
                />
                <Line
                  type="monotone"
                  dataKey="waistCm"
                  name="Waist (cm)"
                  stroke="#10b981"
                  strokeWidth={2}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
      )}

      {loading ? (
        <LoadingSkeleton variant="table" rows={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadData()} />
      ) : filteredRecords.length === 0 ? (
        <EmptyState
          title="No measurement records yet"
          description="Add a new measurement entry to start tracking weight, BMI, and body dimensions."
          icon={<Ruler className="h-6 w-6" />}
          action={
            <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={openAddModal}>
              Add Measurement
            </Button>
          }
        />
      ) : (
        <DataTable columns={columns} data={filteredRecords} keyExtractor={(r) => r.id} />
      )}

      {/* Add / Edit Measurement Modal */}
      <Modal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingRecord ? 'Edit Body Measurement' : 'Record Body Measurement'}
        description="All measurements use metric units (cm and kg). BMI is automatically computed."
        size="lg"
      >
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Trainee"
              disabled={Boolean(editingRecord) || user?.role === 'trainee'}
              options={trainees.map((t) => ({ value: t.id, label: t.name }))}
              error={errors.traineeId?.message}
              required
              {...register('traineeId')}
            />
            <DatePicker
              label="Measurement date"
              error={errors.measurementDate?.message}
              required
              {...register('measurementDate')}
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
              label="Weight (kg)"
              type="number"
              step="0.1"
              error={errors.weightKg?.message}
              required
              {...register('weightKg')}
            />
            <Input
              label="Waist (cm)"
              type="number"
              step="0.1"
              error={errors.waistCm?.message}
              required
              {...register('waistCm')}
            />
            <Input
              label="Chest (cm)"
              type="number"
              step="0.1"
              error={errors.chestCm?.message}
              required
              {...register('chestCm')}
            />
            <Input
              label="Hip (cm)"
              type="number"
              step="0.1"
              error={errors.hipCm?.message}
              required
              {...register('hipCm')}
            />
            <Input
              label="Body fat % (optional)"
              type="number"
              step="0.1"
              error={errors.bodyFatPct?.message}
              {...register('bodyFatPct')}
            />
          </div>

          <div className="flex items-center justify-between rounded-xl border border-red-500/30 bg-red-950/25 px-4 py-3 text-xs">
            <span className="font-medium text-red-200">Calculated BMI Preview</span>
            <span className="text-sm font-bold text-red-400 tabular-nums">
              {previewBmi > 0 ? `${previewBmi} (${getBmiCategory(previewBmi).label})` : 'Enter valid height & weight'}
            </span>
          </div>

          <Textarea label="Notes" placeholder="Time of day, fasted state, or coach observations..." {...register('notes')} />

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={isSubmitting}>
              {editingRecord ? 'Update Measurement' : 'Save Measurement'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

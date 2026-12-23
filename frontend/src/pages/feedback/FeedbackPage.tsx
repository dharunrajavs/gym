import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2, Clock, MessageSquarePlus, MessageSquareText } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  Avatar,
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
  StatusBadge,
  Textarea,
  getStatusTone,
  notify,
} from '../../components/ui';
import { useAuth } from '../../context/useAuth';
import { feedbackService, traineeService } from '../../services/apiService';
import type { ProgressFeedback, ReviewStatus, Trainee } from '../../types';
import { addDaysIso, formatDate, formatDateTime, REVIEW_STATUS_LABELS } from '../../utils/formatters';

const createFeedbackSchema = z.object({
  traineeId: z.string().min(1, 'Select a trainee.'),
  followUpDate: z.string().min(1, 'Follow-up date is required.'),
  traineeFeedback: z.string().min(5, 'Enter trainee feedback or check-in notes.'),
  trainerComments: z.string().optional(),
  reviewStatus: z.enum(['pending', 'in_review', 'resolved', 'follow_up_scheduled']),
  notes: z.string().optional(),
});

type CreateFeedbackValues = z.infer<typeof createFeedbackSchema>;

const reviewActionSchema = z.object({
  reviewStatus: z.enum(['pending', 'in_review', 'resolved', 'follow_up_scheduled']),
  followUpDate: z.string().min(1, 'Follow-up date required.'),
  trainerComments: z.string().min(3, 'Enter trainer comments.'),
  actionTaken: z.string().min(3, 'Describe the review action recorded.'),
  notes: z.string().optional(),
});

type ReviewActionValues = z.infer<typeof reviewActionSchema>;

export function FeedbackPage() {
  const { user } = useAuth();
  const canReview = user?.role === 'admin' || user?.role === 'trainer';

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSample, setIsSample] = useState(true);

  const [feedbackList, setFeedbackList] = useState<ProgressFeedback[]>([]);
  const [trainees, setTrainees] = useState<Trainee[]>([]);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [createOpen, setCreateOpen] = useState(false);
  const [reviewTarget, setReviewTarget] = useState<ProgressFeedback | null>(null);

  const createForm = useForm<CreateFeedbackValues>({
    resolver: zodResolver(createFeedbackSchema),
    defaultValues: {
      followUpDate: addDaysIso(4),
      reviewStatus: 'pending',
    },
  });

  const reviewForm = useForm<ReviewActionValues>({
    resolver: zodResolver(reviewActionSchema),
  });

  const userId = user?.id;
  const userRole = user?.role;

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [fbRes, tRes] = await Promise.all([feedbackService.list(), traineeService.list()]);
      let visible = fbRes.data;
      if (userRole === 'trainer') {
        visible = visible.filter((f) => f.trainerId === userId);
      } else if (userRole === 'trainee') {
        visible = visible.filter((f) => f.traineeId === userId);
      }
      setFeedbackList(visible);
      setTrainees(tRes.data);
      setIsSample(fbRes.isSampleData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load feedback records.');
    } finally {
      setLoading(false);
    }
  }, [userId, userRole]);

  useEffect(() => {
    let active = true;
    Promise.all([feedbackService.list(), traineeService.list()])
      .then(([fbRes, tRes]) => {
        if (!active) return;
        let visible = fbRes.data;
        if (userRole === 'trainer') {
          visible = visible.filter((f) => f.trainerId === userId);
        } else if (userRole === 'trainee') {
          visible = visible.filter((f) => f.traineeId === userId);
        }
        setFeedbackList(visible);
        setTrainees(tRes.data);
        setIsSample(fbRes.isSampleData);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load feedback records.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId, userRole]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return feedbackList.filter((f) => {
      const matchesQ =
        !q ||
        f.traineeName.toLowerCase().includes(q) ||
        f.traineeFeedback.toLowerCase().includes(q) ||
        f.trainerComments.toLowerCase().includes(q);
      const matchesStatus = statusFilter === 'all' || f.reviewStatus === statusFilter;
      return matchesQ && matchesStatus;
    });
  }, [feedbackList, search, statusFilter]);

  const openCreate = () => {
    const defaultTrainee =
      user?.role === 'trainee'
        ? trainees.find((t) => t.id === user.id)
        : trainees[0];
    createForm.reset({
      traineeId: defaultTrainee?.id ?? user?.id ?? '',
      followUpDate: addDaysIso(4),
      traineeFeedback: '',
      trainerComments: '',
      reviewStatus: user?.role === 'trainee' ? 'pending' : 'follow_up_scheduled',
      notes: '',
    });
    setCreateOpen(true);
  };

  const openReviewModal = (fb: ProgressFeedback) => {
    setReviewTarget(fb);
    reviewForm.reset({
      reviewStatus: fb.reviewStatus === 'pending' ? 'follow_up_scheduled' : fb.reviewStatus,
      followUpDate: fb.followUpDate,
      trainerComments: fb.trainerComments,
      actionTaken: '',
      notes: fb.notes ?? '',
    });
  };

  const handleCreateSubmit = async (values: CreateFeedbackValues) => {
    const trainee = trainees.find((t) => t.id === values.traineeId);
    try {
      const res = await feedbackService.create(
        {
          traineeId: values.traineeId,
          traineeName: trainee?.name ?? user?.name ?? 'Trainee',
          trainerId: trainee?.assignedTrainerId ?? 'trainer-1',
          trainerName: trainee?.assignedTrainerName ?? 'Marcus Sterling',
          followUpDate: values.followUpDate,
          traineeFeedback: values.traineeFeedback,
          trainerComments: values.trainerComments ?? '',
          reviewStatus: values.reviewStatus as ReviewStatus,
          notes: values.notes,
        },
        user?.name ?? 'User',
        user?.role ?? 'trainee'
      );
      setFeedbackList((prev) => [res.data, ...prev]);
      notify.success('Feedback record submitted');
      setCreateOpen(false);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Failed to submit feedback.');
    }
  };

  const handleReviewSubmit = async (values: ReviewActionValues) => {
    if (!reviewTarget) return;
    try {
      const res = await feedbackService.addFollowUpAction(reviewTarget.id, {
        reviewStatus: values.reviewStatus as ReviewStatus,
        followUpDate: values.followUpDate,
        trainerComments: values.trainerComments,
        actionTaken: values.actionTaken,
        notes: values.notes,
        performedBy: user?.name ?? 'Trainer',
        performedByRole: user?.role ?? 'trainer',
      });
      setFeedbackList((prev) => prev.map((f) => (f.id === res.data.id ? res.data : f)));
      notify.success('Follow-up review recorded');
      setReviewTarget(null);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to record follow-up.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Feedback & Trainer Follow-Up"
        subtitle="Manage trainee check-ins, trainer comments, scheduled follow-ups, and chronological review history."
        actions={
          <Button leftIcon={<MessageSquarePlus className="h-4 w-4" />} onClick={openCreate}>
            Add Feedback
          </Button>
        }
      />

      {isSample && <SampleDataBanner />}

      <div className="flex flex-col gap-3 rounded-xl border border-zinc-800 bg-zinc-900/90 p-4 shadow-2xs sm:flex-row sm:items-center sm:justify-between">
        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Search trainee or feedback notes..."
          className="w-full sm:max-w-xs"
        />
        <FilterDropdown
          label="Review Status"
          value={statusFilter}
          onChange={setStatusFilter}
          options={Object.entries(REVIEW_STATUS_LABELS).map(([value, label]) => ({
            value,
            label,
          }))}
        />
      </div>

      {loading ? (
        <LoadingSkeleton variant="detail" />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadData()} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No feedback records found"
          description="Submit a trainee check-in or adjust your status filter."
          icon={<MessageSquareText className="h-6 w-6" />}
        />
      ) : (
        <div className="space-y-5">
          {filtered.map((fb) => (
            <Card key={fb.id}>
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-800 pb-4">
                <div className="flex items-center gap-3">
                  <Avatar name={fb.traineeName} size="md" />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-zinc-100">{fb.traineeName}</h3>
                      <StatusBadge
                        label={REVIEW_STATUS_LABELS[fb.reviewStatus]}
                        tone={getStatusTone(fb.reviewStatus)}
                      />
                    </div>
                    <p className="text-xs text-zinc-400">
                      Coach: {fb.trainerName} • Follow-up date:{' '}
                      <strong className="text-zinc-200">{formatDate(fb.followUpDate)}</strong>
                    </p>
                  </div>
                </div>

                {canReview && (
                  <Button
                    size="sm"
                    variant="outline"
                    leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                    onClick={() => openReviewModal(fb)}
                  >
                    Record Review Action
                  </Button>
                )}
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5 text-xs space-y-1.5">
                  <span className="font-semibold uppercase tracking-wider text-zinc-400 text-[11px]">
                    Trainee Feedback
                  </span>
                  <p className="text-sm leading-relaxed text-zinc-200">{fb.traineeFeedback}</p>
                  <p className="text-[11px] text-zinc-500">
                    Submitted {formatDateTime(fb.submittedAt)}
                  </p>
                </div>

                <div className="rounded-xl border border-red-500/25 bg-red-950/20 p-3.5 text-xs space-y-1.5">
                  <span className="font-semibold uppercase tracking-wider text-red-400 text-[11px]">
                    Trainer Comments
                  </span>
                  <p className="text-sm leading-relaxed text-zinc-100">
                    {fb.trainerComments || 'No trainer comments added yet.'}
                  </p>
                  {fb.notes && (
                    <p className="text-[11px] text-zinc-400">
                      <strong>Internal Note:</strong> {fb.notes}
                    </p>
                  )}
                </div>
              </div>

              {/* Clean Timeline Design for Follow-Up History */}
              <div className="mt-5">
                <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Follow-Up Timeline
                </p>
                <ol className="relative ml-2 space-y-4 border-l-2 border-zinc-800 pl-5">
                  {fb.followUpHistory.map((step) => (
                    <li key={step.id} className="relative text-xs">
                      <span className="absolute -left-[27px] top-0.5 flex h-4 w-4 items-center justify-center rounded-full border-2 border-red-500 bg-zinc-950">
                        <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                      </span>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-zinc-100">
                          {step.performedBy}{' '}
                          <span className="font-normal text-zinc-500">
                            ({step.performedByRole})
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500">
                          <Clock className="h-3 w-3" />
                          {formatDateTime(step.recordedAt)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-zinc-300">{step.actionTaken}</p>
                      {step.nextFollowUpDate && (
                        <p className="mt-0.5 text-[11px] font-medium text-red-400">
                          Next follow-up scheduled: {formatDate(step.nextFollowUpDate)}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Add Feedback Modal */}
      <Modal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add Feedback & Follow-Up Record"
        size="md"
      >
        <form onSubmit={createForm.handleSubmit(handleCreateSubmit)} className="space-y-4">
          <Select
            label="Trainee"
            disabled={user?.role === 'trainee'}
            options={trainees.map((t) => ({ value: t.id, label: t.name }))}
            error={createForm.formState.errors.traineeId?.message}
            required
            {...createForm.register('traineeId')}
          />

          <DatePicker
            label="Follow-up date"
            error={createForm.formState.errors.followUpDate?.message}
            required
            {...createForm.register('followUpDate')}
          />

          <Textarea
            label="Trainee feedback"
            placeholder="Energy levels, soreness, schedule feedback..."
            error={createForm.formState.errors.traineeFeedback?.message}
            required
            {...createForm.register('traineeFeedback')}
          />

          {canReview && (
            <>
              <Select
                label="Review status"
                options={Object.entries(REVIEW_STATUS_LABELS).map(([value, label]) => ({
                  value,
                  label,
                }))}
                {...createForm.register('reviewStatus')}
              />
              <Textarea
                label="Trainer comments"
                {...createForm.register('trainerComments')}
              />
            </>
          )}

          <Input label="Additional notes" {...createForm.register('notes')} />

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={createForm.formState.isSubmitting}>
              Submit Feedback
            </Button>
          </div>
        </form>
      </Modal>

      {/* Record Review Action Modal */}
      <Modal
        isOpen={Boolean(reviewTarget)}
        onClose={() => setReviewTarget(null)}
        title={`Review Action — ${reviewTarget?.traineeName ?? ''}`}
        description="Update follow-up status, coach comments, and append an action to the timeline."
        size="md"
      >
        <form onSubmit={reviewForm.handleSubmit(handleReviewSubmit)} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Review status"
              options={Object.entries(REVIEW_STATUS_LABELS).map(([value, label]) => ({
                value,
                label,
              }))}
              {...reviewForm.register('reviewStatus')}
            />
            <DatePicker
              label="Next follow-up date"
              error={reviewForm.formState.errors.followUpDate?.message}
              required
              {...reviewForm.register('followUpDate')}
            />
          </div>

          <Input
            label="Action taken (timeline entry)"
            placeholder="e.g. Adjusted squat tempo and scheduled Friday check-in"
            error={reviewForm.formState.errors.actionTaken?.message}
            required
            {...reviewForm.register('actionTaken')}
          />

          <Textarea
            label="Trainer comments"
            error={reviewForm.formState.errors.trainerComments?.message}
            required
            {...reviewForm.register('trainerComments')}
          />

          <Input label="Follow-up notes" {...reviewForm.register('notes')} />

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setReviewTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={reviewForm.formState.isSubmitting}>
              Record Action
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

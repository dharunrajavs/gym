import { zodResolver } from '@hookform/resolvers/zod';
import { ShieldCheck, UserPlus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  Button,
  Card,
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
  notify,
} from '../../components/ui';
import { auditLogService, userAdminService } from '../../services/apiService';
import type { AuditLog } from '../../types';
import { formatDateTime, ROLE_LABELS } from '../../utils/formatters';

const provisionStaffSchema = z.object({
  name: z.string().min(2, 'Full name must be at least 2 characters.'),
  email: z.string().email('Enter a valid email address.'),
  phone: z.string().optional(),
  role: z.enum(['nutrition_professional', 'admin']),
  password: z.string().min(8, 'Initial password must be at least 8 characters.'),
});

type ProvisionStaffValues = z.infer<typeof provisionStaffSchema>;

export function AuditLogsPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSample, setIsSample] = useState(true);

  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [search, setSearch] = useState('');
  const [collectionFilter, setCollectionFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ProvisionStaffValues>({
    resolver: zodResolver(provisionStaffSchema),
    defaultValues: {
      name: '',
      email: '',
      phone: '',
      role: 'nutrition_professional',
      password: '',
    },
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await auditLogService.list(100);
      setLogs(res.data);
      setIsSample(res.isSampleData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load audit logs.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    auditLogService
      .list(100)
      .then((res) => {
        if (!active) return;
        setLogs(res.data);
        setIsSample(res.isSampleData);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load audit logs.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const collections = useMemo(
    () => Array.from(new Set(logs.map((l) => l.targetCollection))).sort(),
    [logs]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((entry) => {
      if (collectionFilter !== 'all' && entry.targetCollection !== collectionFilter) return false;
      if (
        q &&
        !entry.action.toLowerCase().includes(q) &&
        !entry.summary.toLowerCase().includes(q) &&
        !entry.targetId.toLowerCase().includes(q) &&
        !entry.actorRole.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [logs, search, collectionFilter]);

  const onProvisionSubmit = async (values: ProvisionStaffValues) => {
    try {
      const res = await userAdminService.provisionStaff(values);
      notify.success(
        `${ROLE_LABELS[values.role]} provisioned`,
        `${res.data.name} (${res.data.email}) is ready.`
      );
      setModalOpen(false);
      reset();
      await loadData();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to provision staff account.');
    }
  };

  if (loading) return <LoadingSkeleton variant="table" rows={6} />;
  if (error) return <ErrorState message={error} onRetry={() => void loadData()} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit & Access Control"
        subtitle="Inspect immutable security audit trails and securely provision authorized nutrition or administrative accounts."
        actions={
          <Button leftIcon={<UserPlus className="h-4 w-4" />} onClick={() => setModalOpen(true)}>
            Provision Staff / Admin
          </Button>
        }
      />

      {isSample && <SampleDataBanner />}

      <Card>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <SearchBar
            value={search}
            onChange={setSearch}
            placeholder="Search action, summary, target ID, role..."
          />
          <FilterDropdown
            label="Collection"
            value={collectionFilter}
            onChange={setCollectionFilter}
            options={[
              { value: 'all', label: 'All Collections' },
              ...collections.map((c) => ({ value: c, label: c })),
            ]}
          />
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          title="No audit events found"
          description="Sensitive actions such as account provisioning, role updates, and plan approvals appear here."
          icon={<ShieldCheck className="h-6 w-6" />}
        />
      ) : (
        <Card bodyClassName="p-0">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-zinc-800 text-left text-sm">
              <thead className="bg-zinc-950/70 text-xs uppercase tracking-wider text-zinc-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Timestamp</th>
                  <th className="px-4 py-3 font-medium">Action</th>
                  <th className="px-4 py-3 font-medium">Actor</th>
                  <th className="px-4 py-3 font-medium">Target</th>
                  <th className="px-4 py-3 font-medium">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80">
                {filtered.map((entry) => (
                  <tr key={entry.id} className="hover:bg-zinc-900/40">
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-zinc-400">
                      {formatDateTime(entry.createdAt)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <StatusBadge label={entry.action} tone="indigo" dot={false} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-zinc-300">
                      <span className="capitalize">{entry.actorRole.replace('_', ' ')}</span>
                      <span className="block text-[11px] text-zinc-500">{entry.actorUid}</span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-zinc-300">
                      {entry.targetCollection}
                      <span className="block text-[11px] text-zinc-500">{entry.targetId}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-200">{entry.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Provision Authorized Staff Account"
        description="Creates an authenticated account with server-verified custom claims (admin-only, never public signup)."
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="provision-staff-form" isLoading={isSubmitting}>
              Provision Account
            </Button>
          </>
        }
      >
        <form
          id="provision-staff-form"
          onSubmit={(e) => void handleSubmit(onProvisionSubmit)(e)}
          className="space-y-4"
        >
          <Input
            label="Full Name"
            required
            placeholder="e.g. Dr. Priya Nair"
            error={errors.name?.message}
            {...register('name')}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Email Address"
              type="email"
              required
              placeholder="staff@pulsetrack.com"
              error={errors.email?.message}
              {...register('email')}
            />
            <Input
              label="Phone (Optional)"
              placeholder="+1 (555) 234-5678"
              {...register('phone')}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Account Role"
              required
              options={[
                { value: 'nutrition_professional', label: 'Nutrition Professional' },
                { value: 'admin', label: 'Administrator' },
              ]}
              error={errors.role?.message}
              {...register('role')}
            />
            <Input
              label="Initial Password"
              type="password"
              required
              placeholder="Minimum 8 characters"
              error={errors.password?.message}
              {...register('password')}
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}

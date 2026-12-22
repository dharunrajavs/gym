import { zodResolver } from '@hookform/resolvers/zod';
import { KeyRound, Save, User as UserIcon } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  Avatar,
  Button,
  Card,
  Input,
  PageHeader,
  StatusBadge,
  notify,
} from '../../components/ui';
import { useAuth } from '../../context/useAuth';
import { authService } from '../../services/apiService';
import { formatDate, ROLE_LABELS } from '../../utils/formatters';

const profileSchema = z.object({
  name: z.string().min(2, 'Full name is required.'),
  email: z.string().email('Valid email required.'),
  phone: z.string().optional(),
});

type ProfileFormValues = z.infer<typeof profileSchema>;

const passwordSchema = z
  .object({
    currentPassword: z.string().min(6, 'Enter your current password.'),
    newPassword: z.string().min(8, 'New password must be at least 8 characters.'),
    confirmPassword: z.string().min(8, 'Confirm your new password.'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'New passwords do not match.',
    path: ['confirmPassword'],
  });

type PasswordFormValues = z.infer<typeof passwordSchema>;

export function ProfilePage() {
  const { user, updateCurrentUser, isDemoMode } = useAuth();
  const [pwLoading, setPwLoading] = useState(false);

  const profileForm = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      name: user?.name ?? '',
      email: user?.email ?? '',
      phone: user?.phone ?? '',
    },
  });

  const passwordForm = useForm<PasswordFormValues>({
    resolver: zodResolver(passwordSchema),
    defaultValues: {
      currentPassword: '',
      newPassword: '',
      confirmPassword: '',
    },
  });

  if (!user) return null;

  const onSaveProfile = async (values: ProfileFormValues) => {
    try {
      const res = await authService.updateProfile(user.id, values);
      updateCurrentUser(res.data);
      notify.success('Profile updated', 'Your profile information has been saved.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to update profile.');
    }
  };

  const onChangePassword = async (values: PasswordFormValues) => {
    setPwLoading(true);
    try {
      await authService.changePassword(user.id, values.currentPassword, values.newPassword);
      notify.success(
        isDemoMode ? 'Password change simulated (Demo)' : 'Password updated',
        isDemoMode
          ? 'In production, this sends a secure request to the backend auth service.'
          : undefined
      );
      passwordForm.reset();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to change password.');
    } finally {
      setPwLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Profile"
        subtitle="Manage your personal account information and security credentials."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Account Overview */}
        <Card className="lg:col-span-4">
          <div className="flex flex-col items-center text-center space-y-3 py-2">
            <Avatar name={user.name} src={user.avatarUrl} size="xl" />
            <div>
              <h2 className="text-lg font-semibold text-zinc-100">{user.name}</h2>
              <p className="text-xs text-zinc-400">{user.email}</p>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge label={ROLE_LABELS[user.role]} tone="indigo" dot={false} />
              <StatusBadge label="Active" tone="success" />
            </div>
            <p className="pt-2 text-xs text-zinc-500">
              Member since {formatDate(user.createdAt)}
            </p>
          </div>
        </Card>

        {/* Edit Profile + Change Password */}
        <div className="space-y-6 lg:col-span-8">
          <Card
            title="Edit Profile"
            description="Update your display name, email, and contact number"
            action={<UserIcon className="h-4 w-4 text-zinc-500" />}
          >
            <form onSubmit={profileForm.handleSubmit(onSaveProfile)} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label="Full name"
                  error={profileForm.formState.errors.name?.message}
                  required
                  {...profileForm.register('name')}
                />
                <Input
                  label="Email address"
                  type="email"
                  error={profileForm.formState.errors.email?.message}
                  required
                  {...profileForm.register('email')}
                />
              </div>
              <Input
                label="Phone number"
                placeholder="+1 (415) 555-0192"
                {...profileForm.register('phone')}
              />
              <div className="flex justify-end">
                <Button
                  type="submit"
                  isLoading={profileForm.formState.isSubmitting}
                  leftIcon={<Save className="h-4 w-4" />}
                >
                  Save Profile
                </Button>
              </div>
            </form>
          </Card>

          <Card
            title="Change Password"
            description="Ensure your account uses a strong, unique password"
            action={<KeyRound className="h-4 w-4 text-zinc-500" />}
          >
            <form onSubmit={passwordForm.handleSubmit(onChangePassword)} className="space-y-4">
              <Input
                label="Current password"
                type="password"
                error={passwordForm.formState.errors.currentPassword?.message}
                required
                {...passwordForm.register('currentPassword')}
              />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label="New password"
                  type="password"
                  error={passwordForm.formState.errors.newPassword?.message}
                  required
                  {...passwordForm.register('newPassword')}
                />
                <Input
                  label="Confirm new password"
                  type="password"
                  error={passwordForm.formState.errors.confirmPassword?.message}
                  required
                  {...passwordForm.register('confirmPassword')}
                />
              </div>
              <div className="flex justify-end">
                <Button type="submit" variant="outline" isLoading={pwLoading}>
                  Update Password
                </Button>
              </div>
            </form>
          </Card>
        </div>
      </div>
    </div>
  );
}

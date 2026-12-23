import { useState } from 'react';
import { authService } from '../../services/apiService';
import { Button } from './Button';
import { Modal } from './Modal';
import { notify } from './notify';

export interface ProvisionedCredentials {
  name: string;
  email: string;
  password: string;
  roleLabel: string;
}

interface ProvisionedCredentialsModalProps {
  credentials: ProvisionedCredentials | null;
  onClose: () => void;
}

/**
 * Displays a one-time temporary password right after admin account provisioning
 * and lets the admin trigger a Firebase password reset email.
 */
export function ProvisionedCredentialsModal({
  credentials,
  onClose,
}: ProvisionedCredentialsModalProps) {
  const [sendingReset, setSendingReset] = useState(false);

  const handleSendReset = async () => {
    if (!credentials) return;
    setSendingReset(true);
    try {
      await authService.sendPasswordReset(credentials.email);
      notify.success('Password reset email sent', credentials.email);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Unable to send reset email.');
    } finally {
      setSendingReset(false);
    }
  };

  return (
    <Modal
      isOpen={Boolean(credentials)}
      onClose={onClose}
      title={`${credentials?.roleLabel ?? 'User'} Account Provisioned`}
      description="Share this one-time password securely or send a password reset email so the user can choose their own password."
      size="sm"
      footer={
        <>
          <Button variant="outline" isLoading={sendingReset} onClick={() => void handleSendReset()}>
            Send Reset Email
          </Button>
          <Button onClick={onClose}>Done</Button>
        </>
      }
    >
      {credentials && (
        <div className="space-y-3 text-sm">
          <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 space-y-1">
            <p className="text-xs text-zinc-400">Account</p>
            <p className="font-medium text-zinc-100">{credentials.name}</p>
            <p className="text-xs text-zinc-300">{credentials.email}</p>
          </div>
          <div className="rounded-lg border border-red-500/30 bg-red-950/20 p-3 space-y-1">
            <p className="text-xs text-red-300">Temporary Password (shown once)</p>
            <p className="font-mono text-sm font-semibold text-zinc-100 select-all">
              {credentials.password}
            </p>
          </div>
        </div>
      )}
    </Modal>
  );
}

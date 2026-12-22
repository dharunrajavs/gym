export type BadgeTone =
  | 'success'
  | 'warning'
  | 'error'
  | 'info'
  | 'neutral'
  | 'indigo';

export function getStatusTone(status: string): BadgeTone {
  switch (status) {
    case 'active':
    case 'completed':
    case 'approved':
    case 'resolved':
      return 'success';
    case 'pending_review':
    case 'pending':
    case 'in_review':
    case 'excused':
    case 'follow_up_scheduled':
      return 'warning';
    case 'inactive':
    case 'missed':
    case 'revision_requested':
      return 'error';
    case 'in_progress':
      return 'info';
    case 'scheduled':
      return 'indigo';
    case 'draft':
    case 'unreported':
    default:
      return 'neutral';
  }
}

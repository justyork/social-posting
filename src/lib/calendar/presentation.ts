import type { ContentItemStatus } from '@/lib/domain/aggregate-status';

const TITLE_MAX = 42;

export function truncateTitle(body: string): string {
  const trimmed = body.trim();
  if (trimmed.length <= TITLE_MAX) {
    return trimmed;
  }
  return `${trimmed.slice(0, TITLE_MAX - 1)}…`;
}

export function statusClassName(status: ContentItemStatus): string {
  switch (status) {
    case 'published':
      return 'event-published';
    case 'failed':
      return 'event-failed';
    case 'partial':
      return 'event-partial';
    case 'publishing':
      return 'event-publishing';
    case 'draft':
      return 'event-draft';
    case 'cancelled':
      return 'event-cancelled';
    case 'scheduled':
    default:
      return 'event-scheduled';
  }
}

export function statusBorderColor(status: ContentItemStatus): string {
  switch (status) {
    case 'published':
      return 'var(--color-success)';
    case 'failed':
      return 'var(--color-error)';
    case 'partial':
      return 'var(--color-warning)';
    case 'draft':
      return 'var(--color-text-muted)';
    case 'publishing':
    case 'scheduled':
    default:
      return 'var(--color-scheduled)';
  }
}

export function connectionDot(input: {
  status: string;
  tokenExpiresAt: string | null;
  hasToken: boolean;
}): 'ok' | 'warn' | 'err' | 'off' {
  if (!input.hasToken && input.status !== 'active') {
    return 'off';
  }
  if (input.status === 'expired' || input.status === 'revoked') {
    return 'err';
  }
  if (input.tokenExpiresAt) {
    const ms = new Date(input.tokenExpiresAt).getTime() - Date.now();
    if (ms < 7 * 24 * 60 * 60 * 1000) {
      return 'warn';
    }
  }
  if (input.status === 'active' && input.hasToken) {
    return 'ok';
  }
  return 'off';
}

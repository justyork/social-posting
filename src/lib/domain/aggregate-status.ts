export type ContentItemStatus =
  | 'draft'
  | 'scheduled'
  | 'publishing'
  | 'published'
  | 'partial'
  | 'failed'
  | 'cancelled';

export type ChannelDeliveryStatus =
  | 'pending'
  | 'publishing'
  | 'published'
  | 'failed'
  | 'skipped';

export interface ChannelDeliveryRow {
  status: ChannelDeliveryStatus;
  external_post_id: string | null;
}

export function deriveContentItemStatus(
  deliveries: ChannelDeliveryRow[],
  itemStatus?: string,
): ContentItemStatus {
  if (itemStatus === 'cancelled') {
    return 'cancelled';
  }

  if (deliveries.length === 0) {
    if (itemStatus === 'scheduled' || itemStatus === 'partial' || itemStatus === 'publishing') {
      return itemStatus as ContentItemStatus;
    }
    return 'draft';
  }

  const statuses = deliveries.map((d) => d.status);

  if (statuses.every((s) => s === 'skipped')) {
    return itemStatus === 'scheduled' ? 'scheduled' : 'draft';
  }

  if (statuses.some((s) => s === 'publishing')) {
    return 'publishing';
  }

  const active = statuses.filter((s) => s !== 'skipped');
  if (active.length === 0) {
    return 'draft';
  }

  if (active.every((s) => s === 'published')) {
    return 'published';
  }

  if (active.every((s) => s === 'failed')) {
    return 'failed';
  }

  if (active.some((s) => s === 'published') && active.some((s) => s === 'failed')) {
    return 'partial';
  }

  if (active.some((s) => s === 'pending' || s === 'publishing')) {
    return itemStatus === 'scheduled' ? 'scheduled' : 'publishing';
  }

  return 'scheduled';
}

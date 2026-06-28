import { truncateTitle } from '@/lib/calendar/presentation';
import type { CalendarEventDto } from '@/lib/calendar/types';
import type { ContentItemStatus } from '@/lib/domain/aggregate-status';
import type { CalendarQueryRow } from '@/lib/domain/content-items';

export function mapRowsToCalendarEvents(rows: CalendarQueryRow[]): CalendarEventDto[] {
  const byId = new Map<string, CalendarEventDto>();

  for (const row of rows) {
    let event = byId.get(row.id);
    if (!event) {
      event = {
        id: row.id,
        title: truncateTitle(row.body),
        start: row.scheduled_at,
        status: row.status as ContentItemStatus,
        body: row.body,
        deliveries: [],
        mediaThumbUrl: null,
        mediaCount: row.media_count,
      };
      byId.set(row.id, event);
    }

    if (row.delivery_id && row.connection_id) {
      event.deliveries.push({
        id: row.delivery_id,
        status: row.delivery_status ?? 'pending',
        connectionId: row.connection_id,
        displayName: row.display_name,
        provider: row.provider ?? 'twitter',
        externalPostId: row.external_post_id,
        errorCode: row.error_code,
        errorMessage: row.error_message,
      });
    }
  }

  return [...byId.values()];
}

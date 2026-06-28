import { getDb } from '@/lib/db';
import { syncContentItemStatus } from '@/lib/domain/content-items';
import type { ChannelDeliveryRow } from '@/lib/domain/content-items';

export function getDeliveryById(deliveryId: string): ChannelDeliveryRow | null {
  const row = getDb()
    .prepare('SELECT * FROM channel_deliveries WHERE id = ?')
    .get(deliveryId) as ChannelDeliveryRow | undefined;
  return row ?? null;
}

export function retryFailedDelivery(deliveryId: string): ChannelDeliveryRow {
  const db = getDb();
  const delivery = getDeliveryById(deliveryId);
  if (!delivery) {
    throw new Error('DELIVERY_NOT_FOUND');
  }

  if (delivery.external_post_id) {
    throw new Error('DELIVERY_ALREADY_PUBLISHED');
  }

  if (delivery.status !== 'failed') {
    throw new Error('DELIVERY_NOT_RETRYABLE');
  }

  db.prepare(`
    UPDATE channel_deliveries SET
      status = 'pending',
      error_code = NULL,
      error_message = NULL
    WHERE id = ?
  `).run(deliveryId);

  syncContentItemStatus(delivery.content_item_id);

  return {
    ...delivery,
    status: 'pending',
    error_code: null,
    error_message: null,
  };
}

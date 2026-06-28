import { getDb } from '@/lib/db';
import { syncContentItemStatus, countPublishedToday } from '@/lib/domain/content-items';
import { getProjectById } from '@/lib/domain/projects';
import { getProvider } from '@/lib/providers/registry';
import { ProviderError } from '@/lib/providers/types';
import {
  notifyContentPartial,
  notifyDeliveryFailed,
  notifyDeliveryPublished,
} from '@/lib/webhooks/dispatcher';
import { nowIso } from '@/lib/utils/ids';
import { TimeoutError } from '@/lib/utils/timeout';

const MAX_RETRIES = 3;

interface DueItemRow {
  id: string;
  project_id: string;
  body: string;
  status: string;
}

interface PendingDeliveryRow {
  id: string;
  content_item_id: string;
  connection_id: string;
  retry_count: number;
  external_post_id: string | null;
}

export interface PublishLoopResult {
  processedItems: number;
  publishedDeliveries: number;
  failedDeliveries: number;
}

export async function runPublishLoop(): Promise<PublishLoopResult> {
  recoverStuckPublishing();
  const db = getDb();
  const now = nowIso();
  const dueItems = db
    .prepare(`
      SELECT id, project_id, body, status
      FROM content_items
      WHERE status IN ('scheduled', 'publishing', 'partial')
        AND scheduled_at IS NOT NULL
        AND scheduled_at <= ?
      ORDER BY scheduled_at ASC
      LIMIT 20
    `)
    .all(now) as DueItemRow[];

  let processedItems = 0;
  let publishedDeliveries = 0;
  let failedDeliveries = 0;

  for (const item of dueItems) {
    const project = getProjectById(item.project_id);
    if (!project) {
      continue;
    }

    const publishedToday = countPublishedToday(item.project_id);
    if (publishedToday >= project.max_posts_per_day) {
      continue;
    }

    const deliveries = db
      .prepare(`
        SELECT id, content_item_id, connection_id, retry_count, external_post_id
        FROM channel_deliveries
        WHERE content_item_id = ?
          AND status IN ('pending', 'failed')
          AND external_post_id IS NULL
      `)
      .all(item.id) as PendingDeliveryRow[];

    if (deliveries.length === 0) {
      continue;
    }

    db.prepare("UPDATE content_items SET status = 'publishing', updated_at = ? WHERE id = ?").run(
      nowIso(),
      item.id,
    );

    for (const delivery of deliveries) {
      if (delivery.retry_count >= MAX_RETRIES) {
        continue;
      }

      const connection = db
        .prepare('SELECT provider FROM connections WHERE id = ?')
        .get(delivery.connection_id) as { provider: string } | undefined;

      if (!connection) {
        markDeliveryFailed(delivery.id, 'CONNECTION_MISSING', 'Connection not found');
        failedDeliveries += 1;
        notifyDeliveryFailed(delivery.id, item.project_id);
        continue;
      }

      db.prepare("UPDATE channel_deliveries SET status = 'publishing' WHERE id = ?").run(delivery.id);

      try {
        const provider = getProvider(connection.provider);
        const result = await provider.publish(delivery.connection_id, {
          body: item.body,
          media: [],
        });

        db.prepare(`
          UPDATE channel_deliveries SET
            status = 'published',
            external_post_id = ?,
            published_at = ?,
            error_code = NULL,
            error_message = NULL
          WHERE id = ?
        `).run(result.externalPostId, result.publishedAt, delivery.id);
        publishedDeliveries += 1;
        notifyDeliveryPublished(delivery.id, item.project_id);
      } catch (error) {
        const code =
          error instanceof ProviderError
            ? error.code
            : error instanceof TimeoutError
              ? 'PUBLISH_TIMEOUT'
              : 'PUBLISH_FAILED';
        const message = error instanceof Error ? error.message : 'Publish failed';
        markDeliveryFailed(delivery.id, code, message, delivery.retry_count + 1);
        failedDeliveries += 1;
        notifyDeliveryFailed(delivery.id, item.project_id);
      }
    }

    const updatedItem = syncContentItemStatus(item.id);
    if (updatedItem.status === 'partial') {
      notifyContentPartial(item.id, item.project_id);
    }
    processedItems += 1;
  }

  return { processedItems, publishedDeliveries, failedDeliveries };
}

function markDeliveryFailed(
  deliveryId: string,
  code: string,
  message: string,
  retryCount?: number,
): void {
  const db = getDb();
  if (retryCount !== undefined) {
    db.prepare(`
      UPDATE channel_deliveries SET
        status = 'failed',
        error_code = ?,
        error_message = ?,
        retry_count = ?
      WHERE id = ?
    `).run(code, message, retryCount, deliveryId);
    return;
  }

  db.prepare(`
    UPDATE channel_deliveries SET
      status = 'failed',
      error_code = ?,
      error_message = ?
    WHERE id = ?
  `).run(code, message, deliveryId);
}

function recoverStuckPublishing(): void {
  const cutoff = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  getDb()
    .prepare(`
      UPDATE channel_deliveries
      SET status = 'pending'
      WHERE status = 'publishing'
        AND external_post_id IS NULL
        AND created_at <= ?
    `)
    .run(cutoff);
}

export function getWorkerHealth(): {
  stuckPublishing: number;
  scheduledDue: number;
} {
  const db = getDb();
  const now = nowIso();
  const stuck = db
    .prepare(`
      SELECT COUNT(*) AS count FROM channel_deliveries
      WHERE status = 'publishing' AND external_post_id IS NULL
    `)
    .get() as { count: number };
  const due = db
    .prepare(`
      SELECT COUNT(*) AS count FROM content_items
      WHERE status IN ('scheduled', 'publishing', 'partial')
        AND scheduled_at IS NOT NULL
        AND scheduled_at <= ?
    `)
    .get(now) as { count: number };

  return { stuckPublishing: stuck.count, scheduledDue: due.count };
}

import {
  createWebhookDelivery,
  getWebhookDeliveryById,
  getWebhookSecret,
  listWebhooksForEvent,
  markWebhookDeliveryAttempt,
  signWebhookPayload,
  type WebhookEvent,
} from '@/lib/domain/webhooks';
import { getContentItemById } from '@/lib/domain/content-items';
import { getDeliveryById } from '@/lib/domain/deliveries';
import { getConnectionById } from '@/lib/domain/content-items';
import { nowIso } from '@/lib/utils/ids';

const RETRY_DELAYS_MS = [0, 5_000, 30_000];

function buildDeliveryPayload(deliveryId: string, event: WebhookEvent): object | null {
  const delivery = getDeliveryById(deliveryId);
  if (!delivery) {
    return null;
  }

  const contentItem = getContentItemById(delivery.content_item_id);
  if (!contentItem) {
    return null;
  }

  const connection = getConnectionById(delivery.connection_id);

  return {
    event,
    timestamp: nowIso(),
    delivery: {
      id: delivery.id,
      contentItemId: delivery.content_item_id,
      connectionId: delivery.connection_id,
      provider: connection?.provider ?? null,
      displayName: connection?.display_name ?? null,
      status: delivery.status,
      externalPostId: delivery.external_post_id,
      publishedAt: delivery.published_at,
      errorCode: delivery.error_code,
      errorMessage: delivery.error_message,
    },
    contentItem: {
      id: contentItem.id,
      projectId: contentItem.project_id,
      body: contentItem.body,
      status: contentItem.status,
      scheduledAt: contentItem.scheduled_at,
    },
  };
}

function buildPartialPayload(contentItemId: string): object | null {
  const contentItem = getContentItemById(contentItemId);
  if (!contentItem) {
    return null;
  }

  return {
    event: 'content.partial' as const,
    timestamp: nowIso(),
    contentItem: {
      id: contentItem.id,
      projectId: contentItem.project_id,
      body: contentItem.body,
      status: contentItem.status,
      scheduledAt: contentItem.scheduled_at,
    },
  };
}

export function emitWebhookEvent(projectId: string, event: WebhookEvent, payload: object): void {
  const webhooks = listWebhooksForEvent(projectId, event);
  for (const webhook of webhooks) {
    const deliveryId = createWebhookDelivery(webhook.id, event, payload);
    void deliverWebhookWithRetries(deliveryId);
  }
}

export function notifyDeliveryPublished(deliveryId: string, projectId: string): void {
  const payload = buildDeliveryPayload(deliveryId, 'delivery.published');
  if (!payload) {
    return;
  }
  emitWebhookEvent(projectId, 'delivery.published', payload);
}

export function notifyDeliveryFailed(deliveryId: string, projectId: string): void {
  const payload = buildDeliveryPayload(deliveryId, 'delivery.failed');
  if (!payload) {
    return;
  }
  emitWebhookEvent(projectId, 'delivery.failed', payload);
}

export function notifyContentPartial(contentItemId: string, projectId: string): void {
  const payload = buildPartialPayload(contentItemId);
  if (!payload) {
    return;
  }
  emitWebhookEvent(projectId, 'content.partial', payload);
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function attemptWebhookDelivery(deliveryId: string): Promise<boolean> {
  const record = getWebhookDeliveryById(deliveryId);
  if (!record) {
    return false;
  }

  const secret = getWebhookSecret(record.webhook);
  const body = record.payload;
  const signature = signWebhookPayload(secret, body);

  try {
    const response = await fetch(record.webhook.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Signature-256': signature,
        'X-Webhook-Event': record.event,
      },
      body,
      signal: AbortSignal.timeout(10_000),
    });

    if (response.ok) {
      markWebhookDeliveryAttempt(deliveryId, 'delivered', record.attempts + 1);
      return true;
    }
  } catch {
    // * Retries handle transient webhook endpoint failures.
  }

  markWebhookDeliveryAttempt(deliveryId, 'pending', record.attempts + 1);
  return false;
}

async function deliverWebhookWithRetries(deliveryId: string): Promise<void> {
  for (let attempt = 0; attempt < RETRY_DELAYS_MS.length; attempt += 1) {
    if (attempt > 0) {
      await sleep(RETRY_DELAYS_MS[attempt] ?? 0);
    }

    const delivered = await attemptWebhookDelivery(deliveryId);
    if (delivered) {
      return;
    }
  }

  markWebhookDeliveryAttempt(deliveryId, 'failed', RETRY_DELAYS_MS.length);
}

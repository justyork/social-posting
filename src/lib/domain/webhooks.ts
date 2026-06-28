import { randomBytes, createHmac } from 'node:crypto';

import { getDb } from '@/lib/db';
import { decryptSecret, encryptSecret } from '@/lib/crypto/token-vault';
import { newId, nowIso } from '@/lib/utils/ids';

export const WEBHOOK_EVENTS = ['delivery.published', 'delivery.failed', 'content.partial'] as const;

export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export interface WebhookRow {
  id: string;
  project_id: string;
  url: string;
  secret_encrypted: string;
  events: string;
  created_at: string;
}

export interface WebhookDeliveryRow {
  id: string;
  webhook_id: string;
  event: string;
  payload: string;
  status: string;
  attempts: number;
  last_attempt_at: string | null;
  created_at: string;
}

function parseEvents(raw: string): WebhookEvent[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((event): event is WebhookEvent =>
      WEBHOOK_EVENTS.includes(event as WebhookEvent),
    );
  } catch {
    return [];
  }
}

export function createWebhook(input: {
  projectId: string;
  url: string;
  secret?: string;
  events: WebhookEvent[];
}): { webhook: WebhookRow; secret: string } {
  const secret = input.secret ?? randomBytes(32).toString('hex');
  const webhook: WebhookRow = {
    id: newId(),
    project_id: input.projectId,
    url: input.url,
    secret_encrypted: encryptSecret(secret),
    events: JSON.stringify(input.events),
    created_at: nowIso(),
  };

  getDb()
    .prepare(`
      INSERT INTO webhooks (id, project_id, url, secret_encrypted, events, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .run(
      webhook.id,
      webhook.project_id,
      webhook.url,
      webhook.secret_encrypted,
      webhook.events,
      webhook.created_at,
    );

  return { webhook, secret };
}

export function listWebhooks(projectId: string): Array<{
  id: string;
  url: string;
  events: WebhookEvent[];
  createdAt: string;
}> {
  const rows = getDb()
    .prepare('SELECT * FROM webhooks WHERE project_id = ? ORDER BY created_at ASC')
    .all(projectId) as WebhookRow[];

  return rows.map((row) => ({
    id: row.id,
    url: row.url,
    events: parseEvents(row.events),
    createdAt: row.created_at,
  }));
}

export function listWebhooksForEvent(projectId: string, event: WebhookEvent): WebhookRow[] {
  const rows = getDb()
    .prepare('SELECT * FROM webhooks WHERE project_id = ?')
    .all(projectId) as WebhookRow[];

  return rows.filter((row) => parseEvents(row.events).includes(event));
}

export function getWebhookSecret(webhook: WebhookRow): string {
  return decryptSecret(webhook.secret_encrypted);
}

export function createWebhookDelivery(webhookId: string, event: WebhookEvent, payload: object): string {
  const id = newId();
  getDb()
    .prepare(`
      INSERT INTO webhook_deliveries (id, webhook_id, event, payload, status, attempts, created_at)
      VALUES (?, ?, ?, ?, 'pending', 0, ?)
    `)
    .run(id, webhookId, event, JSON.stringify(payload), nowIso());
  return id;
}

export function getWebhookDeliveryById(deliveryId: string): (WebhookDeliveryRow & { webhook: WebhookRow }) | null {
  const delivery = getDb()
    .prepare('SELECT * FROM webhook_deliveries WHERE id = ?')
    .get(deliveryId) as WebhookDeliveryRow | undefined;

  if (!delivery) {
    return null;
  }

  const webhook = getDb()
    .prepare('SELECT * FROM webhooks WHERE id = ?')
    .get(delivery.webhook_id) as WebhookRow | undefined;

  if (!webhook) {
    return null;
  }

  return { ...delivery, webhook };
}

export function markWebhookDeliveryAttempt(
  deliveryId: string,
  status: 'delivered' | 'failed' | 'pending',
  attempts: number,
): void {
  getDb()
    .prepare(`
      UPDATE webhook_deliveries
      SET status = ?, attempts = ?, last_attempt_at = ?
      WHERE id = ?
    `)
    .run(status, attempts, nowIso(), deliveryId);
}

export function signWebhookPayload(secret: string, payload: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

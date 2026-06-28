import { describe, expect, it, beforeEach } from 'vitest';

import { getDb, closeDb } from '@/lib/db';
import { scheduleContentItem } from '@/lib/domain/content-items';
import { getDeliveryById, retryFailedDelivery } from '@/lib/domain/deliveries';
import { createProject } from '@/lib/domain/projects';
import { newId, nowIso } from '@/lib/utils/ids';

beforeEach(() => {
  process.env.TOKEN_ENCRYPTION_KEY =
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  closeDb();
  process.env.DATABASE_PATH = ':memory:';
  getDb();
});

describe('retryFailedDelivery', () => {
  it('resets failed delivery to pending when not published', () => {
    const db = getDb();
    const project = createProject('Cross-post');
    const connA = newId();
    const connB = newId();
    const now = nowIso();

    db.prepare(`
      INSERT INTO connections (
        id, project_id, provider, display_name, external_account_id,
        access_token_encrypted, refresh_token_encrypted, token_expires_at, status, created_at
      ) VALUES (?, ?, 'twitter', '@a', '1', NULL, NULL, NULL, 'active', ?),
               (?, ?, 'twitter', '@b', '2', NULL, NULL, NULL, 'active', ?)
    `).run(connA, project.id, now, connB, project.id, now);

    const future = new Date(Date.now() + 3600_000).toISOString();
    const { contentItem, deliveries } = scheduleContentItem({
      projectId: project.id,
      body: 'Cross-post test',
      scheduledAt: future,
      connectionIds: [connA, connB],
    });

    expect(deliveries).toHaveLength(2);

    db.prepare(`
      UPDATE channel_deliveries SET status = 'published', external_post_id = 'tw-1', published_at = ?
      WHERE id = ?
    `).run(now, deliveries[0].id);

    db.prepare(`
      UPDATE channel_deliveries SET status = 'failed', error_code = 'PUBLISH_FAILED', error_message = 'boom'
      WHERE id = ?
    `).run(deliveries[1].id);

    db.prepare("UPDATE content_items SET status = 'partial' WHERE id = ?").run(contentItem.id);

    const retried = retryFailedDelivery(deliveries[1].id);
    expect(retried.status).toBe('pending');
    expect(retried.error_code).toBeNull();
    expect(getDeliveryById(deliveries[0].id)?.status).toBe('published');
    expect(getDeliveryById(deliveries[0].id)?.external_post_id).toBe('tw-1');
  });

  it('rejects retry when delivery already published', () => {
    const db = getDb();
    const project = createProject('Published');
    const connectionId = newId();
    db.prepare(`
      INSERT INTO connections (
        id, project_id, provider, display_name, external_account_id,
        access_token_encrypted, refresh_token_encrypted, token_expires_at, status, created_at
      ) VALUES (?, ?, 'twitter', '@a', '1', NULL, NULL, NULL, 'active', ?)
    `).run(connectionId, project.id, nowIso());

    const { deliveries } = scheduleContentItem({
      projectId: project.id,
      body: 'x',
      scheduledAt: new Date(Date.now() + 3600_000).toISOString(),
      connectionIds: [connectionId],
    });

    db.prepare(`
      UPDATE channel_deliveries SET status = 'published', external_post_id = 'tw-9'
      WHERE id = ?
    `).run(deliveries[0].id);

    expect(() => retryFailedDelivery(deliveries[0].id)).toThrow('DELIVERY_ALREADY_PUBLISHED');
  });
});

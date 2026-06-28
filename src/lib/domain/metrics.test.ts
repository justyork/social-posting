import { describe, expect, it, beforeEach } from 'vitest';

import { closeDb, getDb } from '@/lib/db';
import {
  countPublishedDeliveriesWithMetrics,
  getAnalyticsSummary,
  insertDeliveryMetrics,
  listAnalyticsRows,
  listPublishedDeliveries,
} from '@/lib/domain/metrics';
import { createProject } from '@/lib/domain/projects';
import { newId, nowIso } from '@/lib/utils/ids';

beforeEach(() => {
  process.env.TOKEN_ENCRYPTION_KEY =
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  closeDb();
  process.env.DATABASE_PATH = ':memory:';
  getDb();
});

function seedPublishedDelivery(projectId: string): { deliveryId: string; externalPostId: string } {
  const db = getDb();
  const connectionId = newId();
  const contentItemId = newId();
  const deliveryId = newId();
  const externalPostId = `${Date.now()}`;

  db.prepare(`
    INSERT INTO connections (
      id, project_id, provider, display_name, external_account_id,
      access_token_encrypted, refresh_token_encrypted, token_expires_at, status, created_at
    ) VALUES (?, ?, 'twitter', '@metrics', '99', NULL, NULL, NULL, 'active', ?)
  `).run(connectionId, projectId, nowIso());

  db.prepare(`
    INSERT INTO content_items (id, project_id, body, scheduled_at, status, created_at, updated_at)
    VALUES (?, ?, 'Metrics test post', ?, 'published', ?, ?)
  `).run(contentItemId, projectId, nowIso(), nowIso(), nowIso());

  db.prepare(`
    INSERT INTO channel_deliveries (
      id, content_item_id, connection_id, status, external_post_id, published_at, created_at
    ) VALUES (?, ?, ?, 'published', ?, ?, ?)
  `).run(deliveryId, contentItemId, connectionId, externalPostId, nowIso(), nowIso());

  return { deliveryId, externalPostId };
}

describe('metrics domain', () => {
  it('lists published deliveries for a project', () => {
    const project = createProject('Metrics');
    const seeded = seedPublishedDelivery(project.id);
    const rows = listPublishedDeliveries(project.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.deliveryId).toBe(seeded.deliveryId);
  });

  it('stores metrics and exposes them in analytics rows', () => {
    const project = createProject('Dashboard');
    const seeded = seedPublishedDelivery(project.id);

    insertDeliveryMetrics(seeded.deliveryId, {
      externalPostId: seeded.externalPostId,
      impressions: 120,
      likes: 8,
      retweets: 2,
      replies: 1,
    });

    const rows = listAnalyticsRows(project.id);
    expect(rows[0]?.impressions).toBe(120);
    expect(rows[0]?.likes).toBe(8);

    const summary = getAnalyticsSummary(project.id);
    expect(summary.publishedPosts).toBe(1);
    expect(summary.withMetrics).toBe(1);
    expect(summary.totalImpressions).toBe(120);
    expect(countPublishedDeliveriesWithMetrics(project.id)).toBe(1);
  });

  it('uses the latest metrics snapshot per delivery', () => {
    const project = createProject('Latest');
    const seeded = seedPublishedDelivery(project.id);

    insertDeliveryMetrics(seeded.deliveryId, {
      externalPostId: seeded.externalPostId,
      impressions: 10,
      likes: 1,
      retweets: 0,
      replies: 0,
    });

    insertDeliveryMetrics(seeded.deliveryId, {
      externalPostId: seeded.externalPostId,
      impressions: 25,
      likes: 3,
      retweets: 1,
      replies: 0,
    });

    const rows = listAnalyticsRows(project.id);
    expect(rows[0]?.impressions).toBe(25);
    expect(rows[0]?.likes).toBe(3);
  });
});

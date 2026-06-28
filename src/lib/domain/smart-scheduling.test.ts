import { describe, expect, it, beforeEach } from 'vitest';

import { closeDb, getDb } from '@/lib/db';
import { insertDeliveryMetrics } from '@/lib/domain/metrics';
import { createProject } from '@/lib/domain/projects';
import {
  getSmartScheduleAvailability,
  median,
  pickBestHourForDay,
  pickBestDayOfWeek,
  suggestScheduleTime,
  type EngagementSample,
} from '@/lib/domain/smart-scheduling';
import { newId, nowIso } from '@/lib/utils/ids';

beforeEach(() => {
  process.env.TOKEN_ENCRYPTION_KEY =
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  closeDb();
  process.env.DATABASE_PATH = ':memory:';
  getDb();
});

function seedPublishedDelivery(
  projectId: string,
  publishedAt: string,
  metrics: { likes: number; retweets: number; replies: number },
  connectionId = newId(),
): string {
  const db = getDb();
  const contentItemId = newId();
  const deliveryId = newId();

  const existingConnection = db
    .prepare('SELECT id FROM connections WHERE project_id = ? LIMIT 1')
    .get(projectId) as { id: string } | undefined;

  const resolvedConnectionId = existingConnection?.id ?? connectionId;

  if (!existingConnection) {
    db.prepare(`
      INSERT INTO connections (
        id, project_id, provider, display_name, external_account_id,
        access_token_encrypted, refresh_token_encrypted, token_expires_at, status, created_at
      ) VALUES (?, ?, 'twitter', '@smart', '77', NULL, NULL, NULL, 'active', ?)
    `).run(resolvedConnectionId, projectId, nowIso());
  }

  db.prepare(`
    INSERT INTO content_items (id, project_id, body, scheduled_at, status, created_at, updated_at)
    VALUES (?, ?, 'Smart schedule post', ?, 'published', ?, ?)
  `).run(contentItemId, projectId, publishedAt, nowIso(), nowIso());

  db.prepare(`
    INSERT INTO channel_deliveries (
      id, content_item_id, connection_id, status, external_post_id, published_at, created_at
    ) VALUES (?, ?, ?, 'published', ?, ?, ?)
  `).run(deliveryId, contentItemId, resolvedConnectionId, newId(), publishedAt, nowIso());

  insertDeliveryMetrics(deliveryId, {
    externalPostId: '1',
    impressions: 100,
    likes: metrics.likes,
    retweets: metrics.retweets,
    replies: metrics.replies,
  });

  return deliveryId;
}

describe('smart scheduling', () => {
  it('computes median values', () => {
    expect(median([1, 3, 9])).toBe(3);
    expect(median([1, 2, 3, 4])).toBe(2.5);
  });

  it('requires at least ten published deliveries with metrics', () => {
    const project = createProject('Gate');
    for (let index = 0; index < 9; index += 1) {
      seedPublishedDelivery(
        project.id,
        new Date(Date.now() - index * 86400000).toISOString(),
        { likes: 1, retweets: 0, replies: 0 },
      );
    }

    const availability = getSmartScheduleAvailability(project.id);
    expect(availability.available).toBe(false);
    expect(availability.publishedWithMetrics).toBe(9);

    seedPublishedDelivery(project.id, new Date(Date.now() - 86400000).toISOString(), {
      likes: 2,
      retweets: 0,
      replies: 0,
    });

    expect(getSmartScheduleAvailability(project.id).available).toBe(true);
  });

  it('picks the hour with the highest median engagement for a day', () => {
    const samples: EngagementSample[] = [
      { publishedAt: '2026-06-24T10:00:00.000Z', engagement: 2 },
      { publishedAt: '2026-06-24T10:30:00.000Z', engagement: 4 },
      { publishedAt: '2026-06-24T15:00:00.000Z', engagement: 1 },
    ];

    const bestHour = pickBestHourForDay(samples, 'UTC', 3);
    expect(bestHour?.hour).toBe(10);
    expect(bestHour?.medianEngagement).toBe(3);
  });

  it('returns a future suggestion when enough history exists', () => {
    const project = createProject('Suggest');
    for (let index = 0; index < 10; index += 1) {
      const publishedAt = new Date(Date.UTC(2026, 5, 17 + (index % 3), 10 + (index % 2), 0)).toISOString();
      seedPublishedDelivery(project.id, publishedAt, {
        likes: index % 2 === 0 ? 8 : 2,
        retweets: 1,
        replies: 0,
      });
    }

    const bestDay = pickBestDayOfWeek(
      [
        { publishedAt: '2026-06-17T10:00:00.000Z', engagement: 10 },
        { publishedAt: '2026-06-24T10:00:00.000Z', engagement: 12 },
        { publishedAt: '2026-06-18T15:00:00.000Z', engagement: 2 },
      ],
      'UTC',
    );
    expect(bestDay).not.toBeNull();

    const result = suggestScheduleTime({ projectId: project.id, timeZone: 'UTC' });
    expect(result.available).toBe(true);
    if (result.available) {
      expect(new Date(result.suggestedAt).getTime()).toBeGreaterThan(Date.now());
    }
  });
});

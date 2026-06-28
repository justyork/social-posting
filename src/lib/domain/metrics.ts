import { getDb } from '@/lib/db';
import { newId, nowIso } from '@/lib/utils/ids';
import type { ProviderMetrics } from '@/lib/providers/types';

export interface PublishedDeliveryRow {
  deliveryId: string;
  contentItemId: string;
  connectionId: string;
  provider: string;
  externalPostId: string;
  projectId: string;
}

export interface AnalyticsRow {
  deliveryId: string;
  contentItemId: string;
  body: string;
  publishedAt: string | null;
  displayName: string | null;
  provider: string;
  externalPostId: string | null;
  impressions: number | null;
  likes: number | null;
  retweets: number | null;
  replies: number | null;
  fetchedAt: string | null;
}

export interface AnalyticsSummary {
  publishedPosts: number;
  withMetrics: number;
  totalImpressions: number;
  totalLikes: number;
  totalRetweets: number;
  totalReplies: number;
  lastRefreshedAt: string | null;
}

export function listPublishedDeliveries(projectId?: string): PublishedDeliveryRow[] {
  const db = getDb();
  const query = projectId
    ? `
      SELECT
        cd.id AS deliveryId,
        cd.content_item_id AS contentItemId,
        cd.connection_id AS connectionId,
        c.provider AS provider,
        cd.external_post_id AS externalPostId,
        ci.project_id AS projectId
      FROM channel_deliveries cd
      JOIN content_items ci ON ci.id = cd.content_item_id
      JOIN connections c ON c.id = cd.connection_id
      WHERE cd.status = 'published'
        AND cd.external_post_id IS NOT NULL
        AND ci.project_id = ?
      ORDER BY cd.published_at DESC
    `
    : `
      SELECT
        cd.id AS deliveryId,
        cd.content_item_id AS contentItemId,
        cd.connection_id AS connectionId,
        c.provider AS provider,
        cd.external_post_id AS externalPostId,
        ci.project_id AS projectId
      FROM channel_deliveries cd
      JOIN content_items ci ON ci.id = cd.content_item_id
      JOIN connections c ON c.id = cd.connection_id
      WHERE cd.status = 'published'
        AND cd.external_post_id IS NOT NULL
      ORDER BY cd.published_at DESC
    `;

  return (projectId ? db.prepare(query).all(projectId) : db.prepare(query).all()) as PublishedDeliveryRow[];
}

export function insertDeliveryMetrics(deliveryId: string, metrics: ProviderMetrics): void {
  getDb()
    .prepare(`
      INSERT INTO delivery_metrics (
        id, channel_delivery_id, impressions, likes, retweets, replies, fetched_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      newId(),
      deliveryId,
      metrics.impressions,
      metrics.likes,
      metrics.retweets,
      metrics.replies,
      nowIso(),
    );
}

export function listAnalyticsRows(projectId: string, limit = 50): AnalyticsRow[] {
  return getDb()
    .prepare(`
      SELECT
        cd.id AS deliveryId,
        ci.id AS contentItemId,
        ci.body AS body,
        cd.published_at AS publishedAt,
        c.display_name AS displayName,
        c.provider AS provider,
        cd.external_post_id AS externalPostId,
        dm.impressions AS impressions,
        dm.likes AS likes,
        dm.retweets AS retweets,
        dm.replies AS replies,
        dm.fetched_at AS fetchedAt
      FROM channel_deliveries cd
      JOIN content_items ci ON ci.id = cd.content_item_id
      JOIN connections c ON c.id = cd.connection_id
      LEFT JOIN delivery_metrics dm ON dm.id = (
        SELECT id FROM delivery_metrics
        WHERE channel_delivery_id = cd.id
        ORDER BY fetched_at DESC
        LIMIT 1
      )
      WHERE ci.project_id = ?
        AND cd.status = 'published'
      ORDER BY cd.published_at DESC
      LIMIT ?
    `)
    .all(projectId, limit) as AnalyticsRow[];
}

export function getAnalyticsSummary(projectId: string): AnalyticsSummary {
  const rows = listAnalyticsRows(projectId, 500);
  let withMetrics = 0;
  let totalImpressions = 0;
  let totalLikes = 0;
  let totalRetweets = 0;
  let totalReplies = 0;
  let lastRefreshedAt: string | null = null;

  for (const row of rows) {
    if (row.fetchedAt) {
      withMetrics += 1;
      totalImpressions += row.impressions ?? 0;
      totalLikes += row.likes ?? 0;
      totalRetweets += row.retweets ?? 0;
      totalReplies += row.replies ?? 0;
      if (!lastRefreshedAt || row.fetchedAt > lastRefreshedAt) {
        lastRefreshedAt = row.fetchedAt;
      }
    }
  }

  return {
    publishedPosts: rows.length,
    withMetrics,
    totalImpressions,
    totalLikes,
    totalRetweets,
    totalReplies,
    lastRefreshedAt,
  };
}

export function countPublishedDeliveriesWithMetrics(projectId: string): number {
  const row = getDb()
    .prepare(`
      SELECT COUNT(DISTINCT cd.id) AS count
      FROM channel_deliveries cd
      JOIN content_items ci ON ci.id = cd.content_item_id
      JOIN delivery_metrics dm ON dm.channel_delivery_id = cd.id
      WHERE ci.project_id = ?
        AND cd.status = 'published'
    `)
    .get(projectId) as { count: number };
  return row.count;
}

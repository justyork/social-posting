import { getDb } from '@/lib/db';
import { deriveContentItemStatus } from '@/lib/domain/aggregate-status';
import { newId, nowIso } from '@/lib/utils/ids';

export interface ConnectionRow {
  id: string;
  project_id: string;
  provider: string;
  display_name: string | null;
  external_account_id: string | null;
  access_token_encrypted: string | null;
  refresh_token_encrypted: string | null;
  token_expires_at: string | null;
  status: string;
  created_at: string;
}

export function listConnections(projectId: string): ConnectionRow[] {
  return getDb()
    .prepare('SELECT * FROM connections WHERE project_id = ? ORDER BY created_at ASC')
    .all(projectId) as ConnectionRow[];
}

export function getConnectionById(connectionId: string): ConnectionRow | null {
  const row = getDb().prepare('SELECT * FROM connections WHERE id = ?').get(connectionId) as
    | ConnectionRow
    | undefined;
  return row ?? null;
}

export function upsertConnection(input: {
  projectId: string;
  provider: string;
  displayName: string;
  externalAccountId: string;
  accessTokenEncrypted: string;
  refreshTokenEncrypted: string | null;
  tokenExpiresAt: string | null;
}): ConnectionRow {
  const db = getDb();
  const existing = db
    .prepare(
      'SELECT id FROM connections WHERE project_id = ? AND provider = ? AND external_account_id = ?',
    )
    .get(input.projectId, input.provider, input.externalAccountId) as { id: string } | undefined;

  if (existing) {
    db.prepare(`
      UPDATE connections SET
        display_name = ?,
        access_token_encrypted = ?,
        refresh_token_encrypted = ?,
        token_expires_at = ?,
        status = 'active'
      WHERE id = ?
    `).run(
      input.displayName,
      input.accessTokenEncrypted,
      input.refreshTokenEncrypted,
      input.tokenExpiresAt,
      existing.id,
    );
    return db.prepare('SELECT * FROM connections WHERE id = ?').get(existing.id) as ConnectionRow;
  }

  const row: ConnectionRow = {
    id: newId(),
    project_id: input.projectId,
    provider: input.provider,
    display_name: input.displayName,
    external_account_id: input.externalAccountId,
    access_token_encrypted: input.accessTokenEncrypted,
    refresh_token_encrypted: input.refreshTokenEncrypted,
    token_expires_at: input.tokenExpiresAt,
    status: 'active',
    created_at: nowIso(),
  };

  db.prepare(`
    INSERT INTO connections (
      id, project_id, provider, display_name, external_account_id,
      access_token_encrypted, refresh_token_encrypted, token_expires_at, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    row.id,
    row.project_id,
    row.provider,
    row.display_name,
    row.external_account_id,
    row.access_token_encrypted,
    row.refresh_token_encrypted,
    row.token_expires_at,
    row.status,
    row.created_at,
  );

  return row;
}

export interface ContentItemRow {
  id: string;
  project_id: string;
  body: string;
  scheduled_at: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface ChannelDeliveryRow {
  id: string;
  content_item_id: string;
  connection_id: string;
  status: string;
  external_post_id: string | null;
  published_at: string | null;
  error_code: string | null;
  error_message: string | null;
  retry_count: number;
  created_at: string;
}

export function scheduleContentItem(input: {
  projectId: string;
  body: string;
  scheduledAt: string;
  connectionIds: string[];
}): { contentItem: ContentItemRow; deliveries: ChannelDeliveryRow[] } {
  const db = getDb();
  const now = nowIso();
  const contentItem: ContentItemRow = {
    id: newId(),
    project_id: input.projectId,
    body: input.body,
    scheduled_at: input.scheduledAt,
    status: 'scheduled',
    created_at: now,
    updated_at: now,
  };

  const insertItem = db.prepare(`
    INSERT INTO content_items (id, project_id, body, scheduled_at, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const insertDelivery = db.prepare(`
    INSERT INTO channel_deliveries (
      id, content_item_id, connection_id, status, created_at
    ) VALUES (?, ?, ?, 'pending', ?)
  `);

  const deliveries: ChannelDeliveryRow[] = [];

  const tx = db.transaction(() => {
    insertItem.run(
      contentItem.id,
      contentItem.project_id,
      contentItem.body,
      contentItem.scheduled_at,
      contentItem.status,
      contentItem.created_at,
      contentItem.updated_at,
    );

    for (const connectionId of input.connectionIds) {
      const delivery: ChannelDeliveryRow = {
        id: newId(),
        content_item_id: contentItem.id,
        connection_id: connectionId,
        status: 'pending',
        external_post_id: null,
        published_at: null,
        error_code: null,
        error_message: null,
        retry_count: 0,
        created_at: now,
      };
      insertDelivery.run(delivery.id, delivery.content_item_id, delivery.connection_id, delivery.created_at);
      deliveries.push(delivery);
    }
  });

  tx();
  return { contentItem, deliveries };
}

export function getDeliveriesForItem(contentItemId: string): ChannelDeliveryRow[] {
  return getDb()
    .prepare('SELECT * FROM channel_deliveries WHERE content_item_id = ?')
    .all(contentItemId) as ChannelDeliveryRow[];
}

export function syncContentItemStatus(contentItemId: string): ContentItemRow {
  const db = getDb();
  const item = db.prepare('SELECT * FROM content_items WHERE id = ?').get(contentItemId) as ContentItemRow;
  const deliveries = getDeliveriesForItem(contentItemId);
  const nextStatus = deriveContentItemStatus(
    deliveries.map((d) => ({ status: d.status as never, external_post_id: d.external_post_id })),
    item.status,
  );
  const updatedAt = nowIso();
  db.prepare('UPDATE content_items SET status = ?, updated_at = ? WHERE id = ?').run(
    nextStatus,
    updatedAt,
    contentItemId,
  );
  return { ...item, status: nextStatus, updated_at: updatedAt };
}

export function countPublishedToday(projectId: string): number {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const row = getDb()
    .prepare(`
      SELECT COUNT(*) AS count
      FROM channel_deliveries cd
      JOIN content_items ci ON ci.id = cd.content_item_id
      WHERE ci.project_id = ?
        AND cd.status = 'published'
        AND cd.published_at >= ?
    `)
    .get(projectId, start.toISOString()) as { count: number };
  return row.count;
}

export interface CalendarQueryRow {
  id: string;
  body: string;
  scheduled_at: string;
  status: string;
  delivery_id: string | null;
  delivery_status: string | null;
  connection_id: string | null;
  display_name: string | null;
  provider: string | null;
  external_post_id: string | null;
  error_code: string | null;
  error_message: string | null;
  media_path: string | null;
  media_count: number;
}

export function getContentItemById(contentItemId: string): ContentItemRow | null {
  const row = getDb().prepare('SELECT * FROM content_items WHERE id = ?').get(contentItemId) as
    | ContentItemRow
    | undefined;
  return row ?? null;
}

export function listDraftRows(projectId: string): Pick<ContentItemRow, 'id' | 'body' | 'created_at'>[] {
  return getDb()
    .prepare(`
      SELECT id, body, created_at
      FROM content_items
      WHERE project_id = ?
        AND status = 'draft'
        AND scheduled_at IS NULL
      ORDER BY updated_at DESC
      LIMIT 20
    `)
    .all(projectId) as Pick<ContentItemRow, 'id' | 'body' | 'created_at'>[];
}

export function listCalendarRows(
  projectId: string,
  rangeStart: string,
  rangeEnd: string,
): CalendarQueryRow[] {
  return getDb()
    .prepare(`
      SELECT
        ci.id,
        ci.body,
        ci.scheduled_at,
        ci.status,
        cd.id AS delivery_id,
        cd.status AS delivery_status,
        cd.connection_id,
        c.display_name,
        c.provider,
        cd.external_post_id,
        cd.error_code,
        cd.error_message,
        (
          SELECT pm.file_path FROM post_media pm
          WHERE pm.content_item_id = ci.id
          ORDER BY pm.sort_order ASC, pm.id ASC
          LIMIT 1
        ) AS media_path,
        (
          SELECT COUNT(*) FROM post_media pm WHERE pm.content_item_id = ci.id
        ) AS media_count
      FROM content_items ci
      LEFT JOIN channel_deliveries cd ON cd.content_item_id = ci.id
      LEFT JOIN connections c ON c.id = cd.connection_id
      WHERE ci.project_id = ?
        AND ci.scheduled_at IS NOT NULL
        AND ci.scheduled_at >= ?
        AND ci.scheduled_at < ?
        AND ci.status != 'cancelled'
      ORDER BY ci.scheduled_at ASC
    `)
    .all(projectId, rangeStart, rangeEnd) as CalendarQueryRow[];
}

export function saveDraftContentItem(input: {
  projectId: string;
  body: string;
}): ContentItemRow {
  const db = getDb();
  const now = nowIso();
  const contentItem: ContentItemRow = {
    id: newId(),
    project_id: input.projectId,
    body: input.body,
    scheduled_at: null,
    status: 'draft',
    created_at: now,
    updated_at: now,
  };

  db.prepare(`
    INSERT INTO content_items (id, project_id, body, scheduled_at, status, created_at, updated_at)
    VALUES (?, ?, ?, NULL, 'draft', ?, ?)
  `).run(
    contentItem.id,
    contentItem.project_id,
    contentItem.body,
    contentItem.created_at,
    contentItem.updated_at,
  );

  return contentItem;
}

export interface ContentItemDetailRow {
  item: ContentItemRow;
  deliveries: Array<{
    id: string;
    status: string;
    connectionId: string;
    displayName: string | null;
    provider: string;
    externalPostId: string | null;
    errorCode: string | null;
    errorMessage: string | null;
    publishedAt: string | null;
  }>;
}

export function getContentItemDetail(contentItemId: string): ContentItemDetailRow | null {
  const item = getContentItemById(contentItemId);
  if (!item) {
    return null;
  }

  const deliveries = getDb()
    .prepare(`
      SELECT
        cd.id,
        cd.status,
        cd.connection_id,
        cd.external_post_id,
        cd.error_code,
        cd.error_message,
        cd.published_at,
        c.display_name,
        c.provider
      FROM channel_deliveries cd
      LEFT JOIN connections c ON c.id = cd.connection_id
      WHERE cd.content_item_id = ?
      ORDER BY cd.created_at ASC
    `)
    .all(contentItemId) as Array<{
      id: string;
      status: string;
      connection_id: string;
      external_post_id: string | null;
      error_code: string | null;
      error_message: string | null;
      published_at: string | null;
      display_name: string | null;
      provider: string | null;
    }>;

  return {
    item,
    deliveries: deliveries.map((d) => ({
      id: d.id,
      status: d.status,
      connectionId: d.connection_id,
      displayName: d.display_name,
      provider: d.provider ?? 'twitter',
      externalPostId: d.external_post_id,
      errorCode: d.error_code,
      errorMessage: d.error_message,
      publishedAt: d.published_at,
    })),
  };
}

export function rescheduleContentItem(
  contentItemId: string,
  scheduledAt: string,
): ContentItemRow {
  const db = getDb();
  const item = getContentItemById(contentItemId);
  if (!item) {
    throw new Error('CONTENT_NOT_FOUND');
  }

  if (item.status === 'cancelled' || item.status === 'published') {
    throw new Error('CONTENT_NOT_RESCHEDULABLE');
  }

  if (new Date(scheduledAt).getTime() <= Date.now()) {
    throw new Error('SCHEDULE_IN_PAST');
  }

  const updatedAt = nowIso();
  db.prepare(`
    UPDATE content_items
    SET scheduled_at = ?, status = 'scheduled', updated_at = ?
    WHERE id = ?
  `).run(scheduledAt, updatedAt, contentItemId);

  return { ...item, scheduled_at: scheduledAt, status: 'scheduled', updated_at: updatedAt };
}

function syncContentItemDeliveries(
  contentItemId: string,
  connectionIds: string[],
): void {
  const db = getDb();
  const existing = getDeliveriesForItem(contentItemId);
  const targetIds = new Set(connectionIds);

  for (const delivery of existing) {
    if (delivery.status === 'published') {
      continue;
    }
    if (!targetIds.has(delivery.connection_id)) {
      db.prepare('DELETE FROM channel_deliveries WHERE id = ?').run(delivery.id);
    }
  }

  const remainingConnectionIds = new Set(
    getDeliveriesForItem(contentItemId).map((d) => d.connection_id),
  );
  const now = nowIso();

  for (const connectionId of connectionIds) {
    if (remainingConnectionIds.has(connectionId)) {
      continue;
    }
    db.prepare(`
      INSERT INTO channel_deliveries (
        id, content_item_id, connection_id, status, created_at
      ) VALUES (?, ?, ?, 'pending', ?)
    `).run(newId(), contentItemId, connectionId, now);
  }
}

export function updateContentItem(
  contentItemId: string,
  input: {
    body?: string;
    scheduledAt?: string | null;
    connectionIds?: string[];
  },
): ContentItemRow {
  const db = getDb();
  const item = getContentItemById(contentItemId);
  if (!item) {
    throw new Error('CONTENT_NOT_FOUND');
  }

  if (['published', 'cancelled', 'publishing'].includes(item.status)) {
    throw new Error('CONTENT_NOT_EDITABLE');
  }

  const body = input.body?.trim() ?? item.body;
  if (!body) {
    throw new Error('BODY_REQUIRED');
  }

  let scheduledAt = item.scheduled_at;
  let status = item.status;

  if (input.scheduledAt !== undefined) {
    if (input.scheduledAt === null) {
      scheduledAt = null;
      status = 'draft';
    } else {
      if (new Date(input.scheduledAt).getTime() <= Date.now()) {
        throw new Error('SCHEDULE_IN_PAST');
      }
      scheduledAt = input.scheduledAt;
      status = 'scheduled';
    }
  }

  const updatedAt = nowIso();
  db.prepare(`
    UPDATE content_items
    SET body = ?, scheduled_at = ?, status = ?, updated_at = ?
    WHERE id = ?
  `).run(body, scheduledAt, status, updatedAt, contentItemId);

  if (input.connectionIds !== undefined) {
    syncContentItemDeliveries(contentItemId, input.connectionIds);
    syncContentItemStatus(contentItemId);
    return getContentItemById(contentItemId)!;
  }

  return { ...item, body, scheduled_at: scheduledAt, status, updated_at: updatedAt };
}

export function deleteContentItem(contentItemId: string): void {
  const db = getDb();
  const item = getContentItemById(contentItemId);
  if (!item) {
    throw new Error('CONTENT_NOT_FOUND');
  }

  if (item.status === 'published') {
    db.prepare(`
      UPDATE content_items SET status = 'cancelled', updated_at = ? WHERE id = ?
    `).run(nowIso(), contentItemId);
    return;
  }

  db.prepare('DELETE FROM content_items WHERE id = ?').run(contentItemId);
}


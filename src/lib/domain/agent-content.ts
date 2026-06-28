import fs from 'node:fs';
import path from 'node:path';
import { isIP } from 'node:net';

import { getDb } from '@/lib/db';
import {
  getConnectionById,
  getContentItemById,
  getDeliveriesForItem,
  saveDraftContentItem,
  scheduleContentItem,
  type ChannelDeliveryRow,
  type ContentItemRow,
} from '@/lib/domain/content-items';
import { findIdempotentContentItem, storeIdempotencyKey } from '@/lib/domain/idempotency';
import { getProjectById } from '@/lib/domain/projects';
import { newId, nowIso } from '@/lib/utils/ids';
import { withTimeout } from '@/lib/utils/timeout';

const MEDIA_FETCH_TIMEOUT_MS = 10_000;
const MAX_MEDIA_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'video/mp4']);

export class AgentContentError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AgentContentError';
  }
}

export interface AgentContentTarget {
  connectionId: string;
}

export interface CreateAgentContentInput {
  projectId: string;
  body: string;
  scheduledAt?: string | null;
  targets?: AgentContentTarget[];
  mediaUrl?: string;
  idempotencyKey?: string;
}

export interface CreateAgentContentResult {
  contentItem: ContentItemRow;
  deliveries: ChannelDeliveryRow[];
  idempotentReplay: boolean;
}

function resolveConnectionIds(projectId: string, targets?: AgentContentTarget[]): string[] {
  if (!targets || targets.length === 0) {
    return [];
  }

  const connectionIds: string[] = [];
  for (const target of targets) {
    if (!target.connectionId?.trim()) {
      throw new AgentContentError('INVALID_TARGET', 'Each target requires connectionId');
    }
    const connection = getConnectionById(target.connectionId);
    if (!connection || connection.project_id !== projectId) {
      throw new AgentContentError('CONNECTION_NOT_FOUND', `Connection not found: ${target.connectionId}`);
    }
    if (connection.status !== 'active') {
      throw new AgentContentError('CONNECTION_INACTIVE', `Connection is not active: ${target.connectionId}`);
    }
    connectionIds.push(connection.id);
  }

  return connectionIds;
}

function isPrivateIp(hostname: string): boolean {
  if (hostname === 'localhost' || hostname.endsWith('.localhost')) {
    return true;
  }

  const ipVersion = isIP(hostname);
  if (ipVersion === 4) {
    const parts = hostname.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 0) return true;
    return false;
  }

  if (ipVersion === 6) {
    const normalized = hostname.toLowerCase();
    return normalized === '::1' || normalized.startsWith('fc') || normalized.startsWith('fd');
  }

  return false;
}

function assertSafeMediaUrl(mediaUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(mediaUrl);
  } catch {
    throw new AgentContentError('INVALID_MEDIA_URL', 'mediaUrl must be a valid URL');
  }

  if (parsed.protocol !== 'https:') {
    throw new AgentContentError('INVALID_MEDIA_URL', 'mediaUrl must use HTTPS');
  }

  if (isPrivateIp(parsed.hostname)) {
    throw new AgentContentError('MEDIA_URL_BLOCKED', 'mediaUrl resolves to a private address');
  }

  return parsed;
}

async function fetchAndStoreMedia(contentItemId: string, mediaUrl: string): Promise<void> {
  const parsed = assertSafeMediaUrl(mediaUrl);
  const response = await withTimeout(fetch(parsed.toString()), MEDIA_FETCH_TIMEOUT_MS, 'Media fetch');

  if (!response.ok) {
    throw new AgentContentError('MEDIA_FETCH_FAILED', `Media fetch failed with status ${response.status}`);
  }

  const contentType = (response.headers.get('content-type') ?? '').split(';')[0]?.trim() ?? '';
  if (!ALLOWED_MIME_TYPES.has(contentType)) {
    throw new AgentContentError('MEDIA_TYPE_NOT_ALLOWED', `Unsupported media type: ${contentType || 'unknown'}`);
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.byteLength > MAX_MEDIA_BYTES) {
    throw new AgentContentError('MEDIA_TOO_LARGE', 'Media exceeds 5MB limit');
  }

  const ext = contentType === 'image/jpeg' ? 'jpg' : contentType.split('/')[1] ?? 'bin';
  const mediaDir = path.join(process.cwd(), 'data', 'media', contentItemId);
  fs.mkdirSync(mediaDir, { recursive: true });
  const fileName = `${newId()}.${ext}`;
  const filePath = path.join(mediaDir, fileName);
  fs.writeFileSync(filePath, buffer);

  getDb()
    .prepare(`
      INSERT INTO post_media (id, content_item_id, file_path, mime_type, sort_order)
      VALUES (?, ?, ?, ?, 0)
    `)
    .run(newId(), contentItemId, filePath, contentType);
}

function attachDeliveriesToDraft(contentItemId: string, connectionIds: string[]): ChannelDeliveryRow[] {
  if (connectionIds.length === 0) {
    return [];
  }

  const db = getDb();
  const now = nowIso();
  const insertDelivery = db.prepare(`
    INSERT INTO channel_deliveries (
      id, content_item_id, connection_id, status, created_at
    ) VALUES (?, ?, ?, 'pending', ?)
  `);

  const deliveries: ChannelDeliveryRow[] = [];
  const tx = db.transaction(() => {
    for (const connectionId of connectionIds) {
      const delivery: ChannelDeliveryRow = {
        id: newId(),
        content_item_id: contentItemId,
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

  return deliveries;
}

export async function createAgentContent(input: CreateAgentContentInput): Promise<CreateAgentContentResult> {
  const project = getProjectById(input.projectId);
  if (!project) {
    throw new AgentContentError('PROJECT_NOT_FOUND', 'Project not found');
  }

  const body = input.body?.trim();
  if (!body) {
    throw new AgentContentError('BODY_REQUIRED', 'body is required');
  }

  if (input.idempotencyKey) {
    const existingId = findIdempotentContentItem(input.idempotencyKey);
    if (existingId) {
      const contentItem = getContentItemById(existingId);
      if (!contentItem) {
        throw new AgentContentError('IDEMPOTENCY_BROKEN', 'Idempotency key references missing content');
      }
      return {
        contentItem,
        deliveries: getDeliveriesForItem(existingId),
        idempotentReplay: true,
      };
    }
  }

  const connectionIds = resolveConnectionIds(input.projectId, input.targets);

  let contentItem: ContentItemRow;
  let deliveries: ChannelDeliveryRow[];

  if (input.scheduledAt) {
    if (new Date(input.scheduledAt).getTime() <= Date.now()) {
      throw new AgentContentError('SCHEDULE_IN_PAST', 'scheduledAt must be in the future');
    }
    const scheduled = scheduleContentItem({
      projectId: input.projectId,
      body,
      scheduledAt: input.scheduledAt,
      connectionIds,
    });
    contentItem = scheduled.contentItem;
    deliveries = scheduled.deliveries;
  } else {
    contentItem = saveDraftContentItem({ projectId: input.projectId, body });
    deliveries = attachDeliveriesToDraft(contentItem.id, connectionIds);
  }

  if (input.mediaUrl) {
    await fetchAndStoreMedia(contentItem.id, input.mediaUrl);
  }

  if (input.idempotencyKey) {
    storeIdempotencyKey(input.idempotencyKey, contentItem.id);
  }

  return { contentItem, deliveries, idempotentReplay: false };
}

export function formatAgentContentResponse(result: CreateAgentContentResult) {
  return {
    contentItem: {
      id: result.contentItem.id,
      projectId: result.contentItem.project_id,
      body: result.contentItem.body,
      scheduledAt: result.contentItem.scheduled_at,
      status: result.contentItem.status,
      createdAt: result.contentItem.created_at,
      updatedAt: result.contentItem.updated_at,
    },
    deliveries: result.deliveries.map((delivery) => ({
      id: delivery.id,
      contentItemId: delivery.content_item_id,
      connectionId: delivery.connection_id,
      status: delivery.status,
      externalPostId: delivery.external_post_id,
      publishedAt: delivery.published_at,
      errorCode: delivery.error_code,
      errorMessage: delivery.error_message,
    })),
    idempotentReplay: result.idempotentReplay,
  };
}

export function formatDeliveryDetail(delivery: ChannelDeliveryRow, projectId: string) {
  return {
    id: delivery.id,
    projectId,
    contentItemId: delivery.content_item_id,
    connectionId: delivery.connection_id,
    status: delivery.status,
    externalPostId: delivery.external_post_id,
    publishedAt: delivery.published_at,
    errorCode: delivery.error_code,
    errorMessage: delivery.error_message,
    retryCount: delivery.retry_count,
    createdAt: delivery.created_at,
  };
}

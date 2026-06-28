import { describe, expect, it, beforeEach } from 'vitest';

import { getDb, closeDb } from '@/lib/db';
import { rescheduleContentItem, scheduleContentItem, saveDraftContentItem, updateContentItem, deleteContentItem, getContentItemById } from '@/lib/domain/content-items';
import { createProject } from '@/lib/domain/projects';
import { newId, nowIso } from '@/lib/utils/ids';

beforeEach(() => {
  process.env.TOKEN_ENCRYPTION_KEY =
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  closeDb();
  process.env.DATABASE_PATH = ':memory:';
  getDb();
});

describe('rescheduleContentItem', () => {
  it('updates scheduled_at for scheduled items', () => {
    const db = getDb();
    const project = createProject('Test Project');
    const connectionId = newId();
    db.prepare(`
      INSERT INTO connections (
        id, project_id, provider, display_name, external_account_id,
        access_token_encrypted, refresh_token_encrypted, token_expires_at, status, created_at
      ) VALUES (?, ?, 'twitter', '@test', '1', NULL, NULL, NULL, 'active', ?)
    `).run(connectionId, project.id, nowIso());

    const future = new Date(Date.now() + 3600_000).toISOString();
    const { contentItem } = scheduleContentItem({
      projectId: project.id,
      body: 'Hello',
      scheduledAt: future,
      connectionIds: [connectionId],
    });

    const newTime = new Date(Date.now() + 7200_000).toISOString();
    const updated = rescheduleContentItem(contentItem.id, newTime);
    expect(updated.scheduled_at).toBe(newTime);
    expect(updated.status).toBe('scheduled');
  });

  it('rejects past schedule times', () => {
    const db = getDb();
    const project = createProject('Another');
    const itemId = newId();
    const past = new Date(Date.now() - 3600_000).toISOString();
    db.prepare(`
      INSERT INTO content_items (id, project_id, body, scheduled_at, status, created_at, updated_at)
      VALUES (?, ?, 'x', ?, 'scheduled', ?, ?)
    `).run(itemId, project.id, past, nowIso(), nowIso());

    expect(() =>
      rescheduleContentItem(itemId, new Date(Date.now() - 60_000).toISOString()),
    ).toThrow('SCHEDULE_IN_PAST');
  });
});

describe('updateContentItem', () => {
  it('updates body and moves draft to scheduled', () => {
    const project = createProject('Edit');
    const draft = saveDraftContentItem({ projectId: project.id, body: 'Old' });
    const future = new Date(Date.now() + 3600_000).toISOString();
    const updated = updateContentItem(draft.id, {
      body: 'New text',
      scheduledAt: future,
      connectionIds: [],
    });
    expect(updated.body).toBe('New text');
    expect(updated.status).toBe('scheduled');
    expect(getContentItemById(draft.id)?.scheduled_at).toBe(future);
  });
});

describe('deleteContentItem', () => {
  it('hard-deletes drafts', () => {
    const project = createProject('Delete');
    const draft = saveDraftContentItem({ projectId: project.id, body: 'bye' });
    deleteContentItem(draft.id);
    expect(getContentItemById(draft.id)).toBeNull();
  });

  it('cancels published items instead of deleting', () => {
    const db = getDb();
    const project = createProject('Published');
    const itemId = newId();
    db.prepare(`
      INSERT INTO content_items (id, project_id, body, scheduled_at, status, created_at, updated_at)
      VALUES (?, ?, 'live', ?, 'published', ?, ?)
    `).run(itemId, project.id, nowIso(), nowIso(), nowIso());

    deleteContentItem(itemId);
    expect(getContentItemById(itemId)?.status).toBe('cancelled');
  });
});

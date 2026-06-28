import { describe, expect, it, beforeEach } from 'vitest';

import { closeDb, getDb } from '@/lib/db';
import { AgentContentError, createAgentContent } from '@/lib/domain/agent-content';
import { findIdempotentContentItem } from '@/lib/domain/idempotency';
import { createProject } from '@/lib/domain/projects';
import { newId, nowIso } from '@/lib/utils/ids';

beforeEach(() => {
  process.env.TOKEN_ENCRYPTION_KEY =
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  closeDb();
  process.env.DATABASE_PATH = ':memory:';
  getDb();
});

function seedConnection(projectId: string): string {
  const connectionId = newId();
  getDb()
    .prepare(`
      INSERT INTO connections (
        id, project_id, provider, display_name, external_account_id,
        access_token_encrypted, refresh_token_encrypted, token_expires_at, status, created_at
      ) VALUES (?, ?, 'twitter', '@agent', '42', NULL, NULL, NULL, 'active', ?)
    `)
    .run(connectionId, projectId, nowIso());
  return connectionId;
}

describe('createAgentContent', () => {
  it('creates a scheduled post with deliveries', async () => {
    const project = createProject('Agent');
    const connectionId = seedConnection(project.id);
    const scheduledAt = new Date(Date.now() + 3600_000).toISOString();

    const result = await createAgentContent({
      projectId: project.id,
      body: 'From agent',
      scheduledAt,
      targets: [{ connectionId }],
      idempotencyKey: 'schedule-1',
    });

    expect(result.idempotentReplay).toBe(false);
    expect(result.contentItem.status).toBe('scheduled');
    expect(result.deliveries).toHaveLength(1);
    expect(findIdempotentContentItem('schedule-1')).toBe(result.contentItem.id);
  });

  it('returns the same content item for duplicate idempotency keys', async () => {
    const project = createProject('Replay');
    const connectionId = seedConnection(project.id);
    const scheduledAt = new Date(Date.now() + 3600_000).toISOString();

    const first = await createAgentContent({
      projectId: project.id,
      body: 'Once',
      scheduledAt,
      targets: [{ connectionId }],
      idempotencyKey: 'dup-key',
    });

    const second = await createAgentContent({
      projectId: project.id,
      body: 'Twice',
      scheduledAt,
      targets: [{ connectionId }],
      idempotencyKey: 'dup-key',
    });

    expect(second.idempotentReplay).toBe(true);
    expect(second.contentItem.id).toBe(first.contentItem.id);
    expect(second.contentItem.body).toBe('Once');
  });

  it('creates a draft when scheduledAt is omitted', async () => {
    const project = createProject('Draft');
    const result = await createAgentContent({
      projectId: project.id,
      body: 'Draft from agent',
    });

    expect(result.contentItem.status).toBe('draft');
    expect(result.contentItem.scheduled_at).toBeNull();
  });

  it('rejects unknown connections', async () => {
    const project = createProject('Bad target');
    await expect(
      createAgentContent({
        projectId: project.id,
        body: 'Nope',
        targets: [{ connectionId: newId() }],
      }),
    ).rejects.toThrow(AgentContentError);
  });
});

import { describe, expect, it, beforeEach } from 'vitest';

import { closeDb, getDb } from '@/lib/db';
import { findIdempotentContentItem, storeIdempotencyKey } from '@/lib/domain/idempotency';
import { newId, nowIso } from '@/lib/utils/ids';

beforeEach(() => {
  process.env.TOKEN_ENCRYPTION_KEY =
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  closeDb();
  process.env.DATABASE_PATH = ':memory:';
  getDb();
});

describe('idempotency keys', () => {
  it('stores and resolves a content item id', () => {
    const contentItemId = newId();
    storeIdempotencyKey('agent-key-1', contentItemId);
    expect(findIdempotentContentItem('agent-key-1')).toBe(contentItemId);
  });

  it('expires stale keys', () => {
    const contentItemId = newId();
    getDb()
      .prepare(`
        INSERT INTO idempotency_keys (key, content_item_id, created_at, expires_at)
        VALUES (?, ?, ?, ?)
      `)
      .run('expired-key', contentItemId, nowIso(), new Date(Date.now() - 60_000).toISOString());

    expect(findIdempotentContentItem('expired-key')).toBeNull();
  });
});

import { getDb } from '@/lib/db';
import { nowIso } from '@/lib/utils/ids';

const TTL_MS = 24 * 60 * 60 * 1000;

export function purgeExpiredIdempotencyKeys(): void {
  getDb()
    .prepare('DELETE FROM idempotency_keys WHERE expires_at <= ?')
    .run(nowIso());
}

export function findIdempotentContentItem(key: string): string | null {
  purgeExpiredIdempotencyKeys();
  const row = getDb()
    .prepare('SELECT content_item_id, expires_at FROM idempotency_keys WHERE key = ?')
    .get(key) as { content_item_id: string; expires_at: string } | undefined;

  if (!row) {
    return null;
  }

  if (new Date(row.expires_at).getTime() <= Date.now()) {
    getDb().prepare('DELETE FROM idempotency_keys WHERE key = ?').run(key);
    return null;
  }

  return row.content_item_id;
}

export function storeIdempotencyKey(key: string, contentItemId: string): void {
  const now = nowIso();
  const expiresAt = new Date(Date.now() + TTL_MS).toISOString();
  getDb()
    .prepare(`
      INSERT INTO idempotency_keys (key, content_item_id, created_at, expires_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET
        content_item_id = excluded.content_item_id,
        created_at = excluded.created_at,
        expires_at = excluded.expires_at
    `)
    .run(key, contentItemId, now, expiresAt);
}

import { describe, expect, it, beforeEach } from 'vitest';

import { closeDb, getDb } from '@/lib/db';
import { createWebhook, getWebhookSecret, signWebhookPayload } from '@/lib/domain/webhooks';
import { createProject } from '@/lib/domain/projects';

beforeEach(() => {
  process.env.TOKEN_ENCRYPTION_KEY =
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  closeDb();
  process.env.DATABASE_PATH = ':memory:';
  getDb();
});

describe('webhooks', () => {
  it('creates a webhook with encrypted secret', () => {
    const project = createProject('Hooks');
    const { webhook, secret } = createWebhook({
      projectId: project.id,
      url: 'https://example.com/hook',
      events: ['delivery.published'],
    });

    expect(webhook.url).toBe('https://example.com/hook');
    expect(secret.length).toBeGreaterThan(10);
    expect(getWebhookSecret(webhook)).toBe(secret);
  });

  it('signs payloads with HMAC-SHA256', () => {
    const payload = JSON.stringify({ event: 'delivery.published' });
    const signature = signWebhookPayload('test-secret', payload);
    expect(signature).toMatch(/^[0-9a-f]{64}$/);
    expect(signature).toBe(signWebhookPayload('test-secret', payload));
  });
});

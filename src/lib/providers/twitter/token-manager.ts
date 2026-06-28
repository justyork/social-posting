import { getDb } from '@/lib/db';
import { decryptSecret, encryptSecret } from '@/lib/crypto/token-vault';
import { getProviderConfig } from '@/lib/domain/projects';
import { TokenExpiredError } from '@/lib/providers/types';
import { TwitterApi } from 'twitter-api-v2';

const refreshLocks = new Map<string, Promise<void>>();

export async function refreshConnectionTokens(connectionId: string): Promise<void> {
  const existing = refreshLocks.get(connectionId);
  if (existing) {
    await existing;
    return;
  }

  const task = doRefresh(connectionId);
  refreshLocks.set(connectionId, task);
  try {
    await task;
  } finally {
    refreshLocks.delete(connectionId);
  }
}

async function doRefresh(connectionId: string): Promise<void> {
  const db = getDb();
  const connection = db.prepare('SELECT * FROM connections WHERE id = ?').get(connectionId) as
    | {
        project_id: string;
        refresh_token_encrypted: string | null;
        token_expires_at: string | null;
        status: string;
      }
    | undefined;

  if (!connection) {
    throw new TokenExpiredError('Connection not found');
  }

  if (connection.status !== 'active') {
    throw new TokenExpiredError('Connection is not active');
  }

  const expiresAt = connection.token_expires_at
    ? new Date(connection.token_expires_at).getTime()
    : null;
  const refreshThresholdMs = 5 * 60 * 1000;

  if (expiresAt && expiresAt - Date.now() > refreshThresholdMs) {
    return;
  }

  if (!connection.refresh_token_encrypted) {
    return;
  }

  const config = getProviderConfig(connection.project_id, 'twitter');
  if (!config) {
    throw new TokenExpiredError('Twitter app config missing');
  }

  const clientId = config.client_id;
  const clientSecret = decryptSecret(config.client_secret_encrypted);
  const refreshToken = decryptSecret(connection.refresh_token_encrypted);

  const appClient = new TwitterApi({ clientId, clientSecret });
  const refreshed = await appClient.refreshOAuth2Token(refreshToken);

  const accessTokenEncrypted = encryptSecret(refreshed.accessToken);
  const refreshTokenEncrypted = refreshed.refreshToken
    ? encryptSecret(refreshed.refreshToken)
    : connection.refresh_token_encrypted;
  const tokenExpiresAt =
    typeof refreshed.expiresIn === 'number'
      ? new Date(Date.now() + refreshed.expiresIn * 1000).toISOString()
      : connection.token_expires_at;

  db.prepare(`
    UPDATE connections SET
      access_token_encrypted = ?,
      refresh_token_encrypted = ?,
      token_expires_at = ?,
      status = 'active'
    WHERE id = ?
  `).run(accessTokenEncrypted, refreshTokenEncrypted, tokenExpiresAt, connectionId);
}

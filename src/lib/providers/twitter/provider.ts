import { randomBytes } from 'node:crypto';

import { getDb } from '@/lib/db';
import { decryptSecret, encryptSecret } from '@/lib/crypto/token-vault';
import { getProviderConfig } from '@/lib/domain/projects';
import { upsertConnection } from '@/lib/domain/content-items';
import { newId, nowIso } from '@/lib/utils/ids';
import type { LocalMedia, ProviderMetrics, PublishInput, PublishResult, SocialProvider, ValidationResult } from '@/lib/providers/types';
import { ProviderError, TokenExpiredError } from '@/lib/providers/types';
import { withTimeout } from '@/lib/utils/timeout';
import { TwitterApi } from 'twitter-api-v2';
import { refreshConnectionTokens } from '@/lib/providers/twitter/token-manager';

const TWITTER_PROVIDER = 'twitter';
const SCOPES = ['tweet.read', 'tweet.write', 'users.read', 'offline.access'] as const;
const PUBLISH_TIMEOUT_MS = 60_000;

function base64Url(buffer: Buffer): string {
  return buffer.toString('base64url');
}

function getProjectOAuthConfig(projectId: string): { clientId: string; clientSecret: string } {
  const config = getProviderConfig(projectId, TWITTER_PROVIDER);
  if (!config) {
    throw new ProviderError('CONFIG_MISSING', 'Twitter app credentials not configured for this project');
  }
  return {
    clientId: config.client_id,
    clientSecret: decryptSecret(config.client_secret_encrypted),
  };
}

function buildOAuthClient(projectId: string): TwitterApi {
  const { clientId, clientSecret } = getProjectOAuthConfig(projectId);
  return new TwitterApi({ clientId, clientSecret });
}

export class TwitterProvider implements SocialProvider {
  readonly providerId = TWITTER_PROVIDER;

  async connect(projectId: string, redirectUri: string): Promise<{ authUrl: string; state: string }> {
    const state = base64Url(randomBytes(16));
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const client = buildOAuthClient(projectId);
    const link = client.generateOAuth2AuthLink(redirectUri, {
      scope: [...SCOPES],
      state,
    });

    getDb()
      .prepare(
        'INSERT INTO oauth_states (id, project_id, state, code_verifier, expires_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(newId(), projectId, link.state, link.codeVerifier, expiresAt);

    const authUrl = link.url.replace(
      'code_challenge_method=s256',
      'code_challenge_method=S256',
    );

    return { authUrl, state: link.state };
  }

  async connectWithManualTokens(
    projectId: string,
    input: {
      accessToken: string;
      refreshToken?: string | null;
      expiresInSeconds?: number | null;
    },
  ): Promise<{ connectionId: string; displayName: string }> {
    const accessToken = input.accessToken.trim();
    if (!accessToken) {
      throw new ProviderError('TOKEN_MISSING', 'Access token is required');
    }

    const client = new TwitterApi(accessToken);
    let me;
    try {
      me = await client.v2.me();
    } catch {
      throw new ProviderError('TOKEN_INVALID', 'Access token rejected by X API — check token and scopes');
    }

    if (!me.data?.id) {
      throw new ProviderError('TOKEN_INVALID', 'Could not resolve X account from access token');
    }

    const username = me.data.username ?? me.data.id;
    const tokenExpiresAt =
      typeof input.expiresInSeconds === 'number' && input.expiresInSeconds > 0
        ? new Date(Date.now() + input.expiresInSeconds * 1000).toISOString()
        : null;

    const refreshToken = input.refreshToken?.trim() || null;
    const connection = upsertConnection({
      projectId,
      provider: TWITTER_PROVIDER,
      displayName: `@${username}`,
      externalAccountId: me.data.id,
      accessTokenEncrypted: encryptSecret(accessToken),
      refreshTokenEncrypted: refreshToken ? encryptSecret(refreshToken) : null,
      tokenExpiresAt,
    });

    return { connectionId: connection.id, displayName: connection.display_name ?? `@${username}` };
  }

  async handleCallback(
    projectId: string,
    code: string,
    state: string,
    redirectUri: string,
  ): Promise<{ connectionId: string }> {
    const db = getDb();
    const oauthState = db
      .prepare('SELECT * FROM oauth_states WHERE state = ?')
      .get(state) as
      | { id: string; project_id: string; code_verifier: string; expires_at: string }
      | undefined;

    if (!oauthState) {
      throw new ProviderError('OAUTH_STATE_INVALID', 'OAuth state not found');
    }

    if (oauthState.project_id !== projectId) {
      throw new ProviderError('OAUTH_PROJECT_MISMATCH', 'OAuth state project mismatch');
    }

    if (new Date(oauthState.expires_at).getTime() < Date.now()) {
      db.prepare('DELETE FROM oauth_states WHERE id = ?').run(oauthState.id);
      throw new ProviderError('OAUTH_STATE_EXPIRED', 'OAuth state expired');
    }

    const client = buildOAuthClient(projectId);
    const { client: loggedClient, accessToken, refreshToken, expiresIn } =
      await client.loginWithOAuth2({
        code,
        codeVerifier: oauthState.code_verifier,
        redirectUri,
      });

    const me = await loggedClient.v2.me();
    const username = me.data.username ?? me.data.id;
    const tokenExpiresAt =
      typeof expiresIn === 'number' ? new Date(Date.now() + expiresIn * 1000).toISOString() : null;

    const connection = upsertConnection({
      projectId,
      provider: TWITTER_PROVIDER,
      displayName: `@${username}`,
      externalAccountId: me.data.id,
      accessTokenEncrypted: encryptSecret(accessToken),
      refreshTokenEncrypted: refreshToken ? encryptSecret(refreshToken) : null,
      tokenExpiresAt,
    });

    db.prepare('DELETE FROM oauth_states WHERE id = ?').run(oauthState.id);
    return { connectionId: connection.id };
  }

  async refreshTokenIfNeeded(connectionId: string): Promise<void> {
    await refreshConnectionTokens(connectionId);
  }

  async publish(connectionId: string, input: PublishInput): Promise<PublishResult> {
    await refreshConnectionTokens(connectionId);

    const connection = getDb()
      .prepare('SELECT * FROM connections WHERE id = ?')
      .get(connectionId) as
      | {
          access_token_encrypted: string | null;
          project_id: string;
        }
      | undefined;

    if (!connection?.access_token_encrypted) {
      throw new TokenExpiredError('Connection has no access token');
    }

    const accessToken = decryptSecret(connection.access_token_encrypted);
    const client = new TwitterApi(accessToken);

    if (input.media.length > 0) {
      throw new ProviderError('MEDIA_NOT_IMPLEMENTED', 'Media upload is deferred to a later phase');
    }

    const tweet = await withTimeout(
      client.v2.tweet(input.body),
      PUBLISH_TIMEOUT_MS,
      'Twitter publish',
    );
    const externalPostId = tweet.data.id;
    const publishedAt = nowIso();

    return { externalPostId, publishedAt };
  }

  async fetchMetrics(connectionId: string, externalPostIds: string[]): Promise<ProviderMetrics[]> {
    if (externalPostIds.length === 0) {
      return [];
    }

    await refreshConnectionTokens(connectionId);

    const connection = getDb()
      .prepare('SELECT access_token_encrypted FROM connections WHERE id = ?')
      .get(connectionId) as { access_token_encrypted: string | null } | undefined;

    if (!connection?.access_token_encrypted) {
      throw new TokenExpiredError('Connection has no access token');
    }

    const accessToken = decryptSecret(connection.access_token_encrypted);
    const client = new TwitterApi(accessToken);
    const results: ProviderMetrics[] = [];

    for (let index = 0; index < externalPostIds.length; index += 100) {
      const batch = externalPostIds.slice(index, index + 100);
      const response = await withTimeout(
        client.v2.tweets(batch, { 'tweet.fields': ['public_metrics'] }),
        30_000,
        'Twitter metrics fetch',
      );

      for (const tweet of response.data ?? []) {
        const metrics = tweet.public_metrics;
        results.push({
          externalPostId: tweet.id,
          impressions: metrics?.impression_count ?? 0,
          likes: metrics?.like_count ?? 0,
          retweets: metrics?.retweet_count ?? 0,
          replies: metrics?.reply_count ?? 0,
        });
      }
    }

    return results;
  }

  validateMedia(files: LocalMedia[]): ValidationResult {
    if (files.length === 0) {
      return { ok: true, errors: [] };
    }
    return { ok: false, errors: ['Media upload not implemented in Phase 1a'] };
  }
}

export const twitterProvider = new TwitterProvider();

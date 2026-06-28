#!/usr/bin/env tsx
/**
 * Terminal PKCE helper when browser OAuth fails.
 *
 * Usage:
 *   npm run twitter:pkce -- --project skyforge-caravan
 *   npm run twitter:pkce -- --project skyforge-caravan --callback "http://127.0.0.1:4001/api/projects/.../auth/callback?state=...&code=..."
 */
import { randomBytes } from 'node:crypto';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

import { getDb } from '../src/lib/db';
import { decryptSecret } from '../src/lib/crypto/token-vault';
import { getProjectBySlug } from '../src/lib/domain/projects';
import { twitterProvider } from '../src/lib/providers/twitter/provider';
import { TwitterApi } from 'twitter-api-v2';

const SCOPES = ['tweet.read', 'tweet.write', 'users.read', 'offline.access'] as const;

function parseArgs(argv: string[]): { projectSlug: string; callbackUrl: string | null } {
  let projectSlug = '';
  let callbackUrl: string | null = null;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--project' && argv[i + 1]) {
      projectSlug = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--callback' && argv[i + 1]) {
      callbackUrl = argv[i + 1];
      i += 1;
    }
  }
  if (!projectSlug) {
    throw new Error('Missing --project <slug>');
  }
  return { projectSlug, callbackUrl };
}

function base64Url(buffer: Buffer): string {
  return buffer.toString('base64url');
}

async function main() {
  const { projectSlug, callbackUrl: callbackArg } = parseArgs(process.argv.slice(2));
  const project = getProjectBySlug(projectSlug);
  if (!project) {
    throw new Error(`Project not found: ${projectSlug}`);
  }

  const config = getDb()
    .prepare('SELECT client_id, client_secret_encrypted FROM project_provider_configs WHERE project_id = ? AND provider = ?')
    .get(project.id, 'twitter') as { client_id: string; client_secret_encrypted: string } | undefined;

  if (!config) {
    throw new Error('Save Twitter Client ID + Secret in Settings first');
  }

  const port = process.env.PORT ?? '4001';
  const host = process.env.HOST ?? '127.0.0.1';
  const redirectUri = `${process.env.APP_BASE_URL ?? `http://${host}:${port}`}/api/projects/${project.id}/auth/callback`;

  const client = new TwitterApi({
    clientId: config.client_id,
    clientSecret: decryptSecret(config.client_secret_encrypted),
  });

  const state = base64Url(randomBytes(16));
  const link = client.generateOAuth2AuthLink(redirectUri, {
    scope: [...SCOPES],
    state,
  });
  const authUrl = link.url.replace('code_challenge_method=s256', 'code_challenge_method=S256');

  console.log('\n1) Add this Callback URL in X Developer Portal (User authentication):\n');
  console.log(`   ${redirectUri}\n`);
  console.log('2) Open this URL in your browser and authorize:\n');
  console.log(`   ${authUrl}\n`);

  let callbackUrl = callbackArg;
  if (!callbackUrl) {
    const rl = readline.createInterface({ input, output });
    callbackUrl = await rl.question(
      '3) Paste the full callback URL from the browser address bar after authorize:\n> ',
    );
    rl.close();
  }

  const parsed = new URL(callbackUrl.trim());
  const code = parsed.searchParams.get('code');
  const returnedState = parsed.searchParams.get('state');
  const oauthError = parsed.searchParams.get('error');

  if (oauthError) {
    throw new Error(`OAuth error: ${oauthError} ${parsed.searchParams.get('error_description') ?? ''}`);
  }
  if (!code || !returnedState) {
    throw new Error('Callback URL must include code and state query params');
  }
  if (returnedState !== link.state) {
    throw new Error('OAuth state mismatch — restart script and try again');
  }

  const { accessToken, refreshToken, expiresIn } = await client.loginWithOAuth2({
    code,
    codeVerifier: link.codeVerifier,
    redirectUri,
  });

  const result = await twitterProvider.connectWithManualTokens(project.id, {
    accessToken,
    refreshToken: refreshToken ?? null,
    expiresInSeconds: expiresIn ?? null,
  });

  console.log(`\nConnected ${result.displayName} (connection ${result.connectionId})\n`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

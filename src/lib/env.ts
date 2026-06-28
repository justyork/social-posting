import path from 'node:path';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function optionalEnv(name: string, fallback: string): string {
  return process.env[name] ?? fallback;
}

export function getHost(): string {
  return optionalEnv('HOST', '127.0.0.1');
}

export function getPort(): number {
  return Number.parseInt(optionalEnv('PORT', '4001'), 10);
}

export function getAppBaseUrl(): string {
  return optionalEnv('APP_BASE_URL', `http://${getHost()}:${getPort()}`);
}

export function getTokenEncryptionKey(): Buffer {
  const hex = requireEnv('TOKEN_ENCRYPTION_KEY');
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error('TOKEN_ENCRYPTION_KEY must be 64 hex characters (32 bytes)');
  }
  return Buffer.from(hex, 'hex');
}

export function getAgentApiKey(): string | null {
  return process.env.AGENT_API_KEY ?? null;
}

export function getUiAuth(): { user: string; password: string } | null {
  const user = process.env.UI_AUTH_USER;
  const password = process.env.UI_AUTH_PASSWORD;
  if (!user || !password) {
    return null;
  }
  return { user, password };
}

export function getDatabasePath(): string {
  return optionalEnv('DATABASE_PATH', path.join(process.cwd(), 'data', 'postcal.db'));
}

export function isWorkerEnabled(): boolean {
  return optionalEnv('WORKER_ENABLED', 'true') !== 'false';
}

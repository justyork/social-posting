import fs from 'node:fs';
import path from 'node:path';

function loadEnvFile(): void {
  const envPath = path.join(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

const TIMEOUT_MS = 45_000;

async function main() {
  loadEnvFile();
  const { closeDb, getDb } = await import('../src/lib/db');
  const { runPublishLoop } = await import('../src/lib/worker/publish-loop');

  getDb();
  const result = await Promise.race([
    runPublishLoop(),
    new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('Publish loop timed out after 45s')), TIMEOUT_MS);
    }),
  ]);
  console.log('Publish loop result:', result);
  const deliveries = getDb()
    .prepare(
      'SELECT status, error_code, error_message, external_post_id FROM channel_deliveries ORDER BY created_at DESC LIMIT 5',
    )
    .all();
  console.log('Deliveries:', deliveries);
  closeDb();
}

main().catch(async (error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  try {
    const { closeDb } = await import('../src/lib/db');
    closeDb();
  } catch {
    // ignore
  }
  process.exit(1);
});

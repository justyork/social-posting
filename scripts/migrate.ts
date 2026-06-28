import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const envPath = path.join(process.cwd(), '.env');
const examplePath = path.join(process.cwd(), '.env.example');

if (!fs.existsSync(envPath)) {
  const key = randomBytes(32).toString('hex');
  const template = fs.readFileSync(examplePath, 'utf8').replace(
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    key,
  );
  fs.writeFileSync(envPath, template);
  console.info('Created .env with random TOKEN_ENCRYPTION_KEY');
}

import { closeDb, getDb } from '../src/lib/db';

getDb();
console.info('Migration complete:', process.env.DATABASE_PATH ?? './data/postcal.db');
closeDb();

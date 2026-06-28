import { getDb } from '@/lib/db';
import { newId, nowIso, slugify } from '@/lib/utils/ids';

export interface ProjectRow {
  id: string;
  workspace_id: string;
  name: string;
  slug: string;
  max_posts_per_day: number;
  created_at: string;
}

const DEFAULT_WORKSPACE_ID = 'default-workspace';

export function ensureDefaultWorkspace(): void {
  const db = getDb();
  const existing = db
    .prepare('SELECT id FROM workspaces WHERE id = ?')
    .get(DEFAULT_WORKSPACE_ID) as { id: string } | undefined;

  if (!existing) {
    db.prepare('INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)').run(
      DEFAULT_WORKSPACE_ID,
      'Default',
      nowIso(),
    );
  }
}

export function listProjects(): ProjectRow[] {
  ensureDefaultWorkspace();
  return getDb()
    .prepare('SELECT * FROM projects ORDER BY created_at ASC')
    .all() as ProjectRow[];
}

export function getProjectById(projectId: string): ProjectRow | null {
  const row = getDb().prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as
    | ProjectRow
    | undefined;
  return row ?? null;
}

export function getProjectBySlug(slug: string): ProjectRow | null {
  const row = getDb().prepare('SELECT * FROM projects WHERE slug = ?').get(slug) as
    | ProjectRow
    | undefined;
  return row ?? null;
}

export function createProject(name: string): ProjectRow {
  ensureDefaultWorkspace();
  const db = getDb();
  const baseSlug = slugify(name);
  let slug = baseSlug;
  let suffix = 1;

  while (db.prepare('SELECT id FROM projects WHERE slug = ?').get(slug)) {
    slug = `${baseSlug}-${suffix}`;
    suffix += 1;
  }

  const project: ProjectRow = {
    id: newId(),
    workspace_id: DEFAULT_WORKSPACE_ID,
    name,
    slug,
    max_posts_per_day: 50,
    created_at: nowIso(),
  };

  db.prepare(
    'INSERT INTO projects (id, workspace_id, name, slug, max_posts_per_day, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(
    project.id,
    project.workspace_id,
    project.name,
    project.slug,
    project.max_posts_per_day,
    project.created_at,
  );

  return project;
}

export interface ProviderConfigRow {
  id: string;
  project_id: string;
  provider: string;
  client_id: string;
  client_secret_encrypted: string;
  created_at: string;
}

export function upsertProviderConfig(
  projectId: string,
  provider: string,
  clientId: string,
  clientSecretEncrypted: string,
): ProviderConfigRow {
  const db = getDb();
  const existing = db
    .prepare('SELECT id FROM project_provider_configs WHERE project_id = ? AND provider = ?')
    .get(projectId, provider) as { id: string } | undefined;

  if (existing) {
    db.prepare(
      'UPDATE project_provider_configs SET client_id = ?, client_secret_encrypted = ? WHERE id = ?',
    ).run(clientId, clientSecretEncrypted, existing.id);
    return db
      .prepare('SELECT * FROM project_provider_configs WHERE id = ?')
      .get(existing.id) as ProviderConfigRow;
  }

  const row: ProviderConfigRow = {
    id: newId(),
    project_id: projectId,
    provider,
    client_id: clientId,
    client_secret_encrypted: clientSecretEncrypted,
    created_at: nowIso(),
  };

  db.prepare(
    'INSERT INTO project_provider_configs (id, project_id, provider, client_id, client_secret_encrypted, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(row.id, row.project_id, row.provider, row.client_id, row.client_secret_encrypted, row.created_at);

  return row;
}

export function getProviderConfig(
  projectId: string,
  provider: string,
): ProviderConfigRow | null {
  const row = getDb()
    .prepare('SELECT * FROM project_provider_configs WHERE project_id = ? AND provider = ?')
    .get(projectId, provider) as ProviderConfigRow | undefined;
  return row ?? null;
}

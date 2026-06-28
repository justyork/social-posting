import { listConnections } from '@/lib/domain/content-items';
import { getProjectBySlug, listProjects } from '@/lib/domain/projects';
import { SettingsWorkspace } from '@/components/settings-workspace';

interface SettingsPageProps {
  searchParams: Promise<{
    project?: string;
    oauth?: string;
    reason?: string;
  }>;
}

export default async function SettingsPage({ searchParams }: SettingsPageProps) {
  const params = await searchParams;
  const projects = listProjects();
  const projectFromQuery = params.project ? getProjectBySlug(params.project) : null;
  const initialProject = projectFromQuery ?? projects[0] ?? null;
  const connections = initialProject ? listConnections(initialProject.id) : [];

  return (
    <SettingsWorkspace
      initialConnections={connections.map((c) => ({
        id: c.id,
        provider: c.provider,
        displayName: c.display_name,
        status: c.status,
      }))}
      initialProjectId={initialProject?.id ?? null}
      oauthReason={params.reason ?? null}
      oauthStatus={params.oauth ?? null}
      projects={projects.map((p) => ({ id: p.id, name: p.name, slug: p.slug }))}
    />
  );
}

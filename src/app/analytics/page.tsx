import { listProjects } from '@/lib/domain/projects';
import { AnalyticsPage } from '@/components/analytics-page';

export default function AnalyticsRoute() {
  const projects = listProjects();

  return (
    <AnalyticsPage
      initialProjectId={projects[0]?.id ?? null}
      projects={projects.map((project) => ({
        id: project.id,
        name: project.name,
        slug: project.slug,
      }))}
    />
  );
}

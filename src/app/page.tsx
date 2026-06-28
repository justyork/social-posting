import { listProjects } from '@/lib/domain/projects';
import { CalendarPage } from '@/components/calendar-page';

export default function HomePage() {
  const projects = listProjects();

  return (
    <CalendarPage
      initialProjectId={projects[0]?.id ?? null}
      projects={projects.map((p) => ({ id: p.id, name: p.name, slug: p.slug }))}
    />
  );
}

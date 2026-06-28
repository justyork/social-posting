'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import type { ConnectionStatusDto, DraftDto } from '@/lib/calendar/types';

interface ProjectOption {
  id: string;
  name: string;
  slug: string;
}

interface AppShellProps {
  projects: ProjectOption[];
  selectedProjectId: string;
  onProjectChange: (projectId: string) => void;
  connections: ConnectionStatusDto[];
  drafts?: DraftDto[];
  onSelectDraft?: (draft: DraftDto) => void;
  topBarExtra?: React.ReactNode;
  children: React.ReactNode;
}

const NAV = [
  { href: '/', label: 'Calendar' },
  { href: '/analytics', label: 'Analytics' },
  { href: '/settings', label: 'Settings' },
];

export function AppShell({
  projects,
  selectedProjectId,
  onProjectChange,
  connections,
  drafts = [],
  onSelectDraft,
  topBarExtra,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const selectedProject = projects.find((p) => p.id === selectedProjectId);

  return (
    <div className="app-shell">
      <aside className="app-sidebar">
        <div className="app-logo">PostCal</div>
        <nav aria-label="Main" role="navigation">
          {NAV.map((item) => (
            <Link
              key={item.href}
              aria-current={pathname === item.href ? 'page' : undefined}
              className="app-nav-link"
              href={item.href}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <section aria-label="Social connections" className="app-connections">
          <div className="app-connections-label">Connections</div>
          {connections.length === 0 ? (
            <div className="app-connections-empty">
              <p>Twitter not connected.</p>
              {selectedProject ? (
                <Link
                  className="app-conn-action"
                  href={`/api/projects/${selectedProject.id}/auth/twitter`}
                >
                  Connect
                </Link>
              ) : null}
            </div>
          ) : (
            connections.map((conn) => (
              <div key={conn.id} className="app-conn">
                <span aria-hidden="true" className={`app-conn-dot app-conn-dot-${conn.dot}`} />
                <div className="app-conn-meta">
                  <div className="app-conn-name">{conn.provider === 'twitter' ? 'X (Twitter)' : conn.provider}</div>
                  <div className="app-conn-handle">{conn.displayName ?? 'not connected'}</div>
                </div>
                {conn.action === 'fix' && selectedProject ? (
                  <Link
                    className="app-conn-action"
                    href={`/settings?project=${selectedProject.slug}&oauth=fix`}
                  >
                    Fix
                  </Link>
                ) : null}
                {conn.action === 'connect' && selectedProject ? (
                  <Link
                    className="app-conn-action"
                    href={`/api/projects/${selectedProject.id}/auth/twitter`}
                  >
                    Connect
                  </Link>
                ) : null}
              </div>
            ))
          )}
        </section>
        {drafts.length > 0 ? (
          <section aria-label="Drafts" className="app-drafts">
            <div className="app-connections-label">Drafts</div>
            {drafts.map((draft) => (
              <button
                key={draft.id}
                className="app-draft-item"
                onClick={() => onSelectDraft?.(draft)}
                type="button"
              >
                {draft.body.length > 48 ? `${draft.body.slice(0, 47)}…` : draft.body}
              </button>
            ))}
            <p className="app-drafts-hint">Drafts stay here until you schedule them.</p>
          </section>
        ) : null}
      </aside>

      <div className="app-main">
        <header className="app-topbar">
          <label className="visually-hidden" htmlFor="project-switcher">
            Project
          </label>
          <select
            className="app-select"
            id="project-switcher"
            onChange={(e) => onProjectChange(e.target.value)}
            value={selectedProjectId}
          >
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
          {topBarExtra}
        </header>
        {children}
      </div>
    </div>
  );
}

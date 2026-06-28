'use client';

import { useCallback, useEffect, useState } from 'react';

import { AppShell } from '@/components/app-shell';
import { CalendarBoard } from '@/components/calendar-board';
import { ComposeDrawer, type ComposeDrawerMode } from '@/components/compose-drawer';
import type { ConnectionStatusDto, DraftDto } from '@/lib/calendar/types';

interface ProjectOption {
  id: string;
  name: string;
  slug: string;
}

interface CalendarPageProps {
  projects: ProjectOption[];
  initialProjectId: string | null;
}

export function CalendarPage({ projects, initialProjectId }: CalendarPageProps) {
  const [projectId, setProjectId] = useState(initialProjectId ?? projects[0]?.id ?? '');
  const [connections, setConnections] = useState<ConnectionStatusDto[]>([]);
  const [drafts, setDrafts] = useState<DraftDto[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState<ComposeDrawerMode>('create');
  const [editContentId, setEditContentId] = useState<string | null>(null);
  const [composeInitialBody, setComposeInitialBody] = useState('');
  const [reloadToken, setReloadToken] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadConnections = useCallback(async (id: string) => {
    if (!id) return;
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const end = new Date(now.getFullYear(), now.getMonth() + 2, 0).toISOString();
    const params = new URLSearchParams({ start, end });
    const res = await fetch(`/api/projects/${id}/calendar?${params}`);
    const data = (await res.json()) as {
      connections?: ConnectionStatusDto[];
      drafts?: DraftDto[];
    };
    setConnections(data.connections ?? []);
    setDrafts(data.drafts ?? []);
  }, []);

  function openCreateDrawer(initialBody = '') {
    setDrawerMode('create');
    setEditContentId(null);
    setComposeInitialBody(initialBody);
    setDrawerOpen(true);
  }

  function openEditDrawer(contentItemId: string) {
    setDrawerMode('edit');
    setEditContentId(contentItemId);
    setComposeInitialBody('');
    setDrawerOpen(true);
  }

  function closeDrawer() {
    setDrawerOpen(false);
    setEditContentId(null);
    setComposeInitialBody('');
  }

  useEffect(() => {
    if (projectId) {
      void loadConnections(projectId);
    }
  }, [projectId, loadConnections, reloadToken]);

  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const res = await fetch('/api/health');
        const data = (await res.json()) as { scheduledDue?: number; running?: boolean };
        if (!active) return;
        if ((data.scheduledDue ?? 0) > 0 || data.running) {
          setReloadToken((t) => t + 1);
          void loadConnections(projectId);
        }
      } catch {
        // ignore polling errors
      }
    };
    const timer = window.setInterval(() => void poll(), 15_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [projectId, loadConnections]);

  useEffect(() => {
    if (!toast && !error) return;
    const timer = window.setTimeout(() => {
      setToast(null);
      setError(null);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [toast, error]);

  if (projects.length === 0) {
    return (
      <main className="mx-auto max-w-xl p-8">
        <h1 className="text-2xl font-semibold">PostCal</h1>
        <p className="muted mt-2">This week is open — create a project first.</p>
        <a className="btn btn-primary mt-4 inline-flex" href="/settings">
          Go to Settings
        </a>
      </main>
    );
  }

  return (
    <>
      <AppShell
        connections={connections}
        drafts={drafts}
        onProjectChange={setProjectId}
        onSelectDraft={(draft) => openEditDrawer(draft.id)}
        projects={projects}
        selectedProjectId={projectId}
        topBarExtra={
          <>
            <button
              className="btn"
              onClick={() => calendarRefToday()}
              type="button"
            >
              Today
            </button>
            <button className="btn btn-primary" onClick={() => openCreateDrawer()} type="button">
              + Compose
            </button>
          </>
        }
      >
        <div aria-live="polite" className="calendar-workspace">
          {projectId ? (
            <CalendarBoard
              key={projectId}
              onError={setError}
              onEventSelect={openEditDrawer}
              projectId={projectId}
              reloadToken={reloadToken}
            />
          ) : null}
        </div>
      </AppShell>

      {toast || error ? (
        <div aria-live="polite" className="app-toast-layer">
          {toast ? <p className="app-toast app-toast-ok">{toast}</p> : null}
          {error ? <p className="app-toast app-toast-err">{error}</p> : null}
        </div>
      ) : null}

      <ComposeDrawer
        contentItemId={editContentId}
        initialBody={composeInitialBody}
        mode={drawerMode}
        onClose={closeDrawer}
        onError={(msg) => {
          setToast(null);
          setError(msg);
        }}
        onSuccess={(msg) => {
          setError(null);
          setToast(msg);
          setReloadToken((t) => t + 1);
          void loadConnections(projectId);
        }}
        open={drawerOpen}
        projectId={projectId}
      />
    </>
  );
}

function calendarRefToday() {
  const todayBtn = document.querySelector('.fc-today-button') as HTMLButtonElement | null;
  todayBtn?.click();
}

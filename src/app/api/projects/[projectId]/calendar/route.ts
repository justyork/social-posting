import { NextResponse } from 'next/server';

import { mapRowsToCalendarEvents } from '@/lib/calendar/map-events';
import { connectionDot } from '@/lib/calendar/presentation';
import { listConnections, listCalendarRows, listDraftRows } from '@/lib/domain/content-items';
import { getProjectById } from '@/lib/domain/projects';

interface RouteParams {
  params: Promise<{ projectId: string }>;
}

export async function GET(request: Request, { params }: RouteParams) {
  const { projectId } = await params;
  const project = getProjectById(projectId);
  if (!project) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  }

  const url = new URL(request.url);
  const start = url.searchParams.get('start');
  const end = url.searchParams.get('end');

  if (!start || !end) {
    return NextResponse.json({ error: 'start and end query params required' }, { status: 400 });
  }

  const rows = listCalendarRows(projectId, start, end);
  const events = mapRowsToCalendarEvents(rows);
  const drafts = listDraftRows(projectId).map((d) => ({
    id: d.id,
    body: d.body,
    createdAt: d.created_at,
  }));
  const connections = listConnections(projectId).map((c) => ({
    id: c.id,
    provider: c.provider,
    displayName: c.display_name,
    status: c.status,
    tokenExpiresAt: c.token_expires_at,
    dot: connectionDot({
      status: c.status,
      tokenExpiresAt: c.token_expires_at,
      hasToken: Boolean(c.access_token_encrypted),
    }),
    action:
      c.status === 'active' && c.access_token_encrypted
        ? connectionDot({
            status: c.status,
            tokenExpiresAt: c.token_expires_at,
            hasToken: true,
          }) === 'warn'
          ? 'fix'
          : 'none'
        : 'connect',
  }));

  return NextResponse.json({ events, connections, drafts });
}

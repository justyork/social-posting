import { NextResponse } from 'next/server';

import { scheduleContentItem, countPublishedToday, listConnections } from '@/lib/domain/content-items';
import { getProjectById } from '@/lib/domain/projects';

interface RouteParams {
  params: Promise<{ projectId: string }>;
}

export async function POST(request: Request, { params }: RouteParams) {
  const { projectId } = await params;
  const project = getProjectById(projectId);
  if (!project) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  }

  const publishedToday = countPublishedToday(projectId);
  if (publishedToday >= project.max_posts_per_day) {
    return NextResponse.json({ error: 'DAILY_CAP_REACHED' }, { status: 429 });
  }

  const body = (await request.json()) as {
    body?: string;
    scheduledAt?: string;
    connectionIds?: string[];
  };

  if (!body.body?.trim()) {
    return NextResponse.json({ error: 'body is required' }, { status: 400 });
  }

  const scheduledAt = body.scheduledAt ?? new Date(Date.now() + 60_000).toISOString();
  if (new Date(scheduledAt).getTime() <= Date.now()) {
    return NextResponse.json({ error: 'scheduledAt must be in the future' }, { status: 400 });
  }

  let connectionIds = body.connectionIds ?? [];
  if (connectionIds.length === 0) {
    connectionIds = listConnections(projectId)
      .filter((c) => c.status === 'active')
      .map((c) => c.id);
  }

  const result = scheduleContentItem({
    projectId,
    body: body.body.trim(),
    scheduledAt,
    connectionIds,
  });

  return NextResponse.json(result, { status: 201 });
}

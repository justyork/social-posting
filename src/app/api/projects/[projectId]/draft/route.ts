import { NextResponse } from 'next/server';

import { saveDraftContentItem } from '@/lib/domain/content-items';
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

  const body = (await request.json()) as { body?: string };
  if (!body.body?.trim()) {
    return NextResponse.json({ error: 'body is required' }, { status: 400 });
  }

  const contentItem = saveDraftContentItem({
    projectId,
    body: body.body.trim(),
  });

  return NextResponse.json({ contentItem }, { status: 201 });
}

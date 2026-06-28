import { NextResponse } from 'next/server';

import { getProjectById } from '@/lib/domain/projects';
import {
  getSmartScheduleAvailability,
  suggestScheduleTime,
} from '@/lib/domain/smart-scheduling';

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
  const timeZone = url.searchParams.get('timezone')?.trim() || 'UTC';
  const referenceDate = url.searchParams.get('referenceDate')?.trim() || undefined;

  const availability = getSmartScheduleAvailability(projectId);
  const suggestion = suggestScheduleTime({ projectId, timeZone, referenceDate });

  return NextResponse.json({
    availability,
    suggestion,
  });
}

import { NextResponse } from 'next/server';

import { getAnalyticsSummary, listAnalyticsRows } from '@/lib/domain/metrics';
import { getProjectById } from '@/lib/domain/projects';

interface RouteParams {
  params: Promise<{ projectId: string }>;
}

export async function GET(_request: Request, { params }: RouteParams) {
  const { projectId } = await params;
  const project = getProjectById(projectId);
  if (!project) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  }

  return NextResponse.json({
    rows: listAnalyticsRows(projectId),
    summary: getAnalyticsSummary(projectId),
  });
}

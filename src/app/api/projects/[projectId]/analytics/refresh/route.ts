import { NextResponse } from 'next/server';

import { getAnalyticsSummary, listAnalyticsRows } from '@/lib/domain/metrics';
import { getProjectById } from '@/lib/domain/projects';
import { runMetricsRefresh } from '@/lib/worker/metrics-refresh';

interface RouteParams {
  params: Promise<{ projectId: string }>;
}

export async function POST(_request: Request, { params }: RouteParams) {
  const { projectId } = await params;
  const project = getProjectById(projectId);
  if (!project) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  }

  try {
    const refresh = await runMetricsRefresh(projectId);
    return NextResponse.json({
      refresh,
      rows: listAnalyticsRows(projectId),
      summary: getAnalyticsSummary(projectId),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Metrics refresh failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

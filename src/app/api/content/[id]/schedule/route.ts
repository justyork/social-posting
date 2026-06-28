import { NextResponse } from 'next/server';

import { rescheduleContentItem } from '@/lib/domain/content-items';

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, { params }: RouteParams) {
  const { id } = await params;

  const body = (await request.json()) as { scheduledAt?: string };
  if (!body.scheduledAt) {
    return NextResponse.json({ error: 'scheduledAt is required' }, { status: 400 });
  }

  try {
    const item = rescheduleContentItem(id, body.scheduledAt);
    return NextResponse.json({ contentItem: item });
  } catch (error) {
    const code = error instanceof Error ? error.message : 'RESCHEDULE_FAILED';
    const status =
      code === 'CONTENT_NOT_FOUND' ? 404 : code === 'SCHEDULE_IN_PAST' ? 400 : 409;
    return NextResponse.json({ error: code }, { status });
  }
}

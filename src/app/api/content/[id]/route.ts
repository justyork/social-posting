import { NextResponse } from 'next/server';

import { deleteContentItem, getContentItemDetail, updateContentItem } from '@/lib/domain/content-items';

interface RouteParams {
  params: Promise<{ id: string }>;
}

const ERROR_STATUS: Record<string, number> = {
  CONTENT_NOT_FOUND: 404,
  CONTENT_NOT_EDITABLE: 409,
  BODY_REQUIRED: 400,
  SCHEDULE_IN_PAST: 400,
};

function errorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : 'Request failed';
  const status = ERROR_STATUS[message] ?? 500;
  return NextResponse.json({ error: message }, { status });
}

export async function GET(_request: Request, { params }: RouteParams) {
  const { id } = await params;
  const detail = getContentItemDetail(id);
  if (!detail) {
    return NextResponse.json({ error: 'Content not found' }, { status: 404 });
  }

  return NextResponse.json(detail);
}

export async function PATCH(request: Request, { params }: RouteParams) {
  const { id } = await params;
  const body = (await request.json()) as {
    body?: string;
    scheduledAt?: string | null;
    connectionIds?: string[];
  };

  try {
    updateContentItem(id, {
      body: body.body,
      scheduledAt: body.scheduledAt,
      connectionIds: body.connectionIds,
    });
    const detail = getContentItemDetail(id);
    return NextResponse.json(detail);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(_request: Request, { params }: RouteParams) {
  const { id } = await params;

  try {
    deleteContentItem(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}

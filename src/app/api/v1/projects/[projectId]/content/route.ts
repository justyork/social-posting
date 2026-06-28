import { NextResponse } from 'next/server';

import { requireAgentApiKey } from '@/lib/api/agent-auth';
import {
  AgentContentError,
  createAgentContent,
  formatAgentContentResponse,
} from '@/lib/domain/agent-content';
import { countPublishedToday } from '@/lib/domain/content-items';
import { getProjectById } from '@/lib/domain/projects';

interface RouteParams {
  params: Promise<{ projectId: string }>;
}

const ERROR_STATUS: Record<string, number> = {
  PROJECT_NOT_FOUND: 404,
  BODY_REQUIRED: 400,
  INVALID_TARGET: 400,
  CONNECTION_NOT_FOUND: 404,
  CONNECTION_INACTIVE: 409,
  SCHEDULE_IN_PAST: 400,
  INVALID_MEDIA_URL: 400,
  MEDIA_URL_BLOCKED: 400,
  MEDIA_FETCH_FAILED: 502,
  MEDIA_TYPE_NOT_ALLOWED: 400,
  MEDIA_TOO_LARGE: 400,
  IDEMPOTENCY_BROKEN: 500,
};

function resolveIdempotencyKey(request: Request, body: { idempotencyKey?: string }): string | undefined {
  const headerKey = request.headers.get('idempotency-key')?.trim();
  if (headerKey) {
    return headerKey;
  }
  return body.idempotencyKey?.trim() || undefined;
}

export async function POST(request: Request, { params }: RouteParams) {
  const authError = requireAgentApiKey(request);
  if (authError) {
    return authError;
  }

  const { projectId } = await params;
  const project = getProjectById(projectId);
  if (!project) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  }

  const body = (await request.json()) as {
    body?: string;
    scheduledAt?: string | null;
    targets?: Array<{ connectionId?: string }>;
    mediaUrl?: string;
    idempotencyKey?: string;
  };

  if (body.scheduledAt) {
    const publishedToday = countPublishedToday(projectId);
    if (publishedToday >= project.max_posts_per_day) {
      return NextResponse.json({ error: 'DAILY_CAP_REACHED' }, { status: 429 });
    }
  }

  try {
    const result = await createAgentContent({
      projectId,
      body: body.body ?? '',
      scheduledAt: body.scheduledAt,
      targets: body.targets?.map((target) => ({ connectionId: target.connectionId ?? '' })),
      mediaUrl: body.mediaUrl,
      idempotencyKey: resolveIdempotencyKey(request, body),
    });

    return NextResponse.json(formatAgentContentResponse(result), {
      status: result.idempotentReplay ? 200 : 201,
    });
  } catch (error) {
    if (error instanceof AgentContentError) {
      const status = ERROR_STATUS[error.code] ?? 400;
      return NextResponse.json({ error: error.code, message: error.message }, { status });
    }
    return NextResponse.json({ error: 'REQUEST_FAILED' }, { status: 500 });
  }
}

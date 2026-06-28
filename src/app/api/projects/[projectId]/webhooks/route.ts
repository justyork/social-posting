import { NextResponse } from 'next/server';

import { requireUiAuth } from '@/lib/api/ui-auth';
import { WEBHOOK_EVENTS, createWebhook, listWebhooks, type WebhookEvent } from '@/lib/domain/webhooks';
import { getProjectById } from '@/lib/domain/projects';

interface RouteParams {
  params: Promise<{ projectId: string }>;
}

function parseEventsInput(raw: unknown): WebhookEvent[] | null {
  if (!Array.isArray(raw) || raw.length === 0) {
    return null;
  }

  const events = raw.filter((event): event is WebhookEvent =>
    WEBHOOK_EVENTS.includes(event as WebhookEvent),
  );

  return events.length > 0 ? events : null;
}

export async function GET(_request: Request, { params }: RouteParams) {
  const { projectId } = await params;
  const project = getProjectById(projectId);
  if (!project) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  }

  return NextResponse.json({ webhooks: listWebhooks(projectId) });
}

export async function POST(request: Request, { params }: RouteParams) {
  const authError = requireUiAuth(request);
  if (authError) {
    return authError;
  }

  const { projectId } = await params;
  const project = getProjectById(projectId);
  if (!project) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  }

  const body = (await request.json()) as {
    url?: string;
    secret?: string;
    events?: unknown;
  };

  const url = body.url?.trim();
  if (!url) {
    return NextResponse.json({ error: 'url is required' }, { status: 400 });
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return NextResponse.json({ error: 'url must be HTTP or HTTPS' }, { status: 400 });
    }
  } catch {
    return NextResponse.json({ error: 'url must be valid' }, { status: 400 });
  }

  const events = parseEventsInput(body.events) ?? [...WEBHOOK_EVENTS];
  const { webhook, secret } = createWebhook({
    projectId,
    url,
    secret: body.secret?.trim() || undefined,
    events,
  });

  return NextResponse.json(
    {
      webhook: {
        id: webhook.id,
        url: webhook.url,
        events,
        createdAt: webhook.created_at,
      },
      secret,
    },
    { status: 201 },
  );
}

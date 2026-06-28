import { NextResponse } from 'next/server';

import { encryptSecret } from '@/lib/crypto/token-vault';
import { getProjectById, getProviderConfig, upsertProviderConfig } from '@/lib/domain/projects';

interface RouteParams {
  params: Promise<{ projectId: string }>;
}

export async function GET(_request: Request, { params }: RouteParams) {
  const { projectId } = await params;
  const project = getProjectById(projectId);
  if (!project) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  }
  const config = getProviderConfig(projectId, 'twitter');
  return NextResponse.json({
    configured: Boolean(config),
    clientId: config?.client_id ?? null,
  });
}

export async function PUT(request: Request, { params }: RouteParams) {
  const { projectId } = await params;
  const project = getProjectById(projectId);
  if (!project) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  }

  const body = (await request.json()) as { clientId?: string; clientSecret?: string };
  if (!body.clientId?.trim() || !body.clientSecret?.trim()) {
    return NextResponse.json({ error: 'clientId and clientSecret are required' }, { status: 400 });
  }

  upsertProviderConfig(
    projectId,
    'twitter',
    body.clientId.trim(),
    encryptSecret(body.clientSecret.trim()),
  );

  return NextResponse.json({ ok: true });
}

import { NextResponse } from 'next/server';

import { listConnections } from '@/lib/domain/content-items';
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

  const connections = listConnections(projectId).map((c) => ({
    id: c.id,
    provider: c.provider,
    displayName: c.display_name,
    externalAccountId: c.external_account_id,
    status: c.status,
    tokenExpiresAt: c.token_expires_at,
  }));

  return NextResponse.json({ connections });
}

import { NextResponse } from 'next/server';

import { getProjectById } from '@/lib/domain/projects';
import { getProvider } from '@/lib/providers/registry';
import { ProviderError } from '@/lib/providers/types';

interface RouteParams {
  params: Promise<{ projectId: string }>;
}

function oauthRedirectUri(request: Request, projectId: string): string {
  return `${new URL(request.url).origin}/api/projects/${projectId}/auth/callback`;
}

export async function GET(_request: Request, { params }: RouteParams) {
  const { projectId } = await params;
  const project = getProjectById(projectId);
  if (!project) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  }

  try {
    const redirectUri = oauthRedirectUri(_request, projectId);
    const provider = getProvider('twitter');
    const { authUrl } = await provider.connect(projectId, redirectUri);
    return NextResponse.redirect(authUrl);
  } catch (error) {
    const message = error instanceof ProviderError ? error.message : 'OAuth start failed';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

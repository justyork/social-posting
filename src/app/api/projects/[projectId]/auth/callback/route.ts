import { NextResponse } from 'next/server';

import { getProjectById } from '@/lib/domain/projects';
import { getProvider } from '@/lib/providers/registry';
import { ProviderError } from '@/lib/providers/types';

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
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const oauthError = url.searchParams.get('error');

  if (oauthError) {
    return NextResponse.redirect(
      new URL(`/settings?project=${project.slug}&oauth=error&reason=${oauthError}`, request.url),
    );
  }

  if (!code || !state) {
    return NextResponse.json({ error: 'Missing OAuth code or state' }, { status: 400 });
  }

  try {
    const redirectUri = `${new URL(request.url).origin}/api/projects/${projectId}/auth/callback`;
    const provider = getProvider('twitter');
    await provider.handleCallback(projectId, code, state, redirectUri);
    return NextResponse.redirect(
      new URL(`/settings?project=${project.slug}&oauth=connected`, request.url),
    );
  } catch (error) {
    const reason = error instanceof ProviderError ? error.code : 'callback_failed';
    return NextResponse.redirect(
      new URL(`/settings?project=${project.slug}&oauth=error&reason=${reason}`, request.url),
    );
  }
}

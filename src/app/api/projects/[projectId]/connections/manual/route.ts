import { NextResponse } from 'next/server';

import { getProjectById } from '@/lib/domain/projects';
import { twitterProvider } from '@/lib/providers/twitter/provider';
import { ProviderError } from '@/lib/providers/types';

interface RouteParams {
  params: Promise<{ projectId: string }>;
}

const ERROR_STATUS: Record<string, number> = {
  CONFIG_MISSING: 400,
  TOKEN_MISSING: 400,
  TOKEN_INVALID: 400,
};

export async function POST(request: Request, { params }: RouteParams) {
  const { projectId } = await params;
  const project = getProjectById(projectId);
  if (!project) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  }

  const body = (await request.json()) as {
    accessToken?: string;
    refreshToken?: string;
    expiresInSeconds?: number;
  };

  try {
    const result = await twitterProvider.connectWithManualTokens(projectId, {
      accessToken: body.accessToken ?? '',
      refreshToken: body.refreshToken,
      expiresInSeconds: body.expiresInSeconds,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    const message = error instanceof ProviderError ? error.message : 'Manual connect failed';
    const code = error instanceof ProviderError ? error.code : 'MANUAL_CONNECT_FAILED';
    const status = ERROR_STATUS[code] ?? 500;
    return NextResponse.json({ error: message, code }, { status });
  }
}

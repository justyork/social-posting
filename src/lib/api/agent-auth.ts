import { NextResponse } from 'next/server';

import { getAgentApiKey } from '@/lib/env';

export function isLocalhostRequest(request: Request): boolean {
  const host = (request.headers.get('host') ?? '').toLowerCase();
  return host.startsWith('127.0.0.1') || host.startsWith('localhost:') || host === 'localhost';
}

export function requireAgentApiKey(request: Request): NextResponse | null {
  if (!isLocalhostRequest(request)) {
    return NextResponse.json({ error: 'AGENT_API_LOCALHOST_ONLY' }, { status: 403 });
  }

  const configuredKey = getAgentApiKey();
  if (!configuredKey) {
    return NextResponse.json({ error: 'AGENT_API_KEY_NOT_CONFIGURED' }, { status: 503 });
  }

  const providedKey = request.headers.get('x-api-key');
  if (!providedKey || providedKey !== configuredKey) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }

  return null;
}

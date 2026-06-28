import { NextResponse } from 'next/server';

import { isLocalhostRequest } from '@/lib/api/agent-auth';
import { getUiAuth } from '@/lib/env';

export function requireUiAuth(request: Request): NextResponse | null {
  const auth = getUiAuth();
  if (!auth) {
    if (isLocalhostRequest(request)) {
      return null;
    }
    return NextResponse.json({ error: 'UI_AUTH_REQUIRED' }, { status: 401 });
  }

  const header = request.headers.get('authorization');
  if (!header?.startsWith('Basic ')) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }

  const decoded = Buffer.from(header.slice('Basic '.length), 'base64').toString('utf8');
  const separator = decoded.indexOf(':');
  if (separator === -1) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }

  const user = decoded.slice(0, separator);
  const password = decoded.slice(separator + 1);
  if (user !== auth.user || password !== auth.password) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }

  return null;
}

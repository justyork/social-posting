import { NextResponse } from 'next/server';

import { getWorkerHealth } from '@/lib/worker/publish-loop';
import { getWorkerRuntimeStatus } from '@/lib/worker/scheduler';

export async function GET() {
  const health = getWorkerHealth();
  const runtime = getWorkerRuntimeStatus();
  return NextResponse.json({
    ok: true,
    worker: runtime.started ? 'running' : 'stopped',
    ...health,
    ...runtime,
    timestamp: new Date().toISOString(),
  });
}

import cron from 'node-cron';

import { isWorkerEnabled } from '@/lib/env';
import { runMetricsRefresh } from '@/lib/worker/metrics-refresh';
import { runPublishLoop } from '@/lib/worker/publish-loop';

const TICK_TIMEOUT_MS = 90_000;
const TICK_INTERVAL_MS = 30_000;
const METRICS_TIMEOUT_MS = 120_000;

let started = false;
let running = false;
let lastTickAt: string | null = null;
let lastTickError: string | null = null;
let lastTickResult: { processedItems: number; publishedDeliveries: number; failedDeliveries: number } | null =
  null;

let metricsRunning = false;
let lastMetricsAt: string | null = null;
let lastMetricsError: string | null = null;
let lastMetricsResult: { refreshedDeliveries: number; failedBatches: number } | null = null;

export function getWorkerRuntimeStatus(): {
  started: boolean;
  running: boolean;
  lastTickAt: string | null;
  lastTickError: string | null;
  lastTickResult: typeof lastTickResult;
  metricsRunning: boolean;
  lastMetricsAt: string | null;
  lastMetricsError: string | null;
  lastMetricsResult: typeof lastMetricsResult;
} {
  return {
    started,
    running,
    lastTickAt,
    lastTickError,
    lastTickResult,
    metricsRunning,
    lastMetricsAt,
    lastMetricsError,
    lastMetricsResult,
  };
}

async function tick(): Promise<void> {
  if (running) {
    return;
  }
  running = true;
  lastTickError = null;
  try {
    const result = await Promise.race([
      runPublishLoop(),
      new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error('Worker tick timed out')), TICK_TIMEOUT_MS);
      }),
    ]);
    lastTickResult = result;
    lastTickAt = new Date().toISOString();
    if (result.publishedDeliveries > 0 || result.failedDeliveries > 0) {
      console.info('[worker] tick complete', result);
    }
  } catch (error) {
    lastTickError = error instanceof Error ? error.message : 'Worker tick failed';
    console.error('[worker] publish loop failed', error);
  } finally {
    running = false;
  }
}

export function startWorker(): void {
  if (started || !isWorkerEnabled()) {
    return;
  }
  started = true;

  void tick();
  setInterval(() => {
    void tick();
  }, TICK_INTERVAL_MS);
  cron.schedule('* * * * *', () => {
    void tick();
  });

  console.info(`[worker] publish loop scheduled (every ${TICK_INTERVAL_MS / 1000}s)`);

  void metricsTick();
  cron.schedule('0 */6 * * *', () => {
    void metricsTick();
  });
  console.info('[worker] metrics refresh scheduled (every 6h)');
}

async function metricsTick(): Promise<void> {
  if (metricsRunning) {
    return;
  }
  metricsRunning = true;
  lastMetricsError = null;
  try {
    const result = await Promise.race([
      runMetricsRefresh(),
      new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error('Metrics refresh timed out')), METRICS_TIMEOUT_MS);
      }),
    ]);
    lastMetricsResult = result;
    lastMetricsAt = new Date().toISOString();
    if (result.refreshedDeliveries > 0 || result.failedBatches > 0) {
      console.info('[worker] metrics refresh complete', result);
    }
  } catch (error) {
    lastMetricsError = error instanceof Error ? error.message : 'Metrics refresh failed';
    console.error('[worker] metrics refresh failed', error);
  } finally {
    metricsRunning = false;
  }
}

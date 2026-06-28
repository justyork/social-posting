import { insertDeliveryMetrics, listPublishedDeliveries } from '@/lib/domain/metrics';
import { getProvider } from '@/lib/providers/registry';
import { ProviderError } from '@/lib/providers/types';

const BATCH_SIZE = 100;

export interface MetricsRefreshResult {
  refreshedDeliveries: number;
  failedBatches: number;
}

export async function runMetricsRefresh(projectId?: string): Promise<MetricsRefreshResult> {
  const deliveries = listPublishedDeliveries(projectId);
  const byConnection = new Map<string, Array<{ deliveryId: string; externalPostId: string }>>();

  for (const delivery of deliveries) {
    const bucket = byConnection.get(delivery.connectionId) ?? [];
    bucket.push({ deliveryId: delivery.deliveryId, externalPostId: delivery.externalPostId });
    byConnection.set(delivery.connectionId, bucket);
  }

  let refreshedDeliveries = 0;
  let failedBatches = 0;

  for (const [connectionId, items] of byConnection) {
    const sample = deliveries.find((delivery) => delivery.connectionId === connectionId);
    if (!sample) {
      continue;
    }

    const provider = getProvider(sample.provider);

    for (let index = 0; index < items.length; index += BATCH_SIZE) {
      const batch = items.slice(index, index + BATCH_SIZE);
      const externalPostIds = batch.map((item) => item.externalPostId);

      try {
        const metrics = await provider.fetchMetrics(connectionId, externalPostIds);
        const metricsByPostId = new Map(metrics.map((entry) => [entry.externalPostId, entry]));

        for (const item of batch) {
          const entry = metricsByPostId.get(item.externalPostId);
          if (!entry) {
            continue;
          }
          insertDeliveryMetrics(item.deliveryId, entry);
          refreshedDeliveries += 1;
        }
      } catch (error) {
        failedBatches += 1;
        const message = error instanceof Error ? error.message : 'Metrics batch failed';
        const code = error instanceof ProviderError ? error.code : 'METRICS_REFRESH_FAILED';
        console.error('[metrics] batch failed', { connectionId, code, message });
      }
    }
  }

  return { refreshedDeliveries, failedBatches };
}

import { countPublishedDeliveriesWithMetrics } from '@/lib/domain/metrics';
import { getProjectById } from '@/lib/domain/projects';
import { getDb } from '@/lib/db';

export const SMART_SCHEDULE_MIN_DELIVERIES = 10;
export const SMART_SCHEDULE_LOOKBACK_DAYS = 30;

const DOW_LABELS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

export interface EngagementSample {
  publishedAt: string;
  engagement: number;
}

export interface SmartScheduleAvailability {
  available: boolean;
  publishedWithMetrics: number;
  required: number;
}

export interface SmartScheduleSuggestion {
  available: true;
  suggestedAt: string;
  dayOfWeek: number;
  dayLabel: string;
  hour: number;
  engagementMedian: number;
  sampleCount: number;
}

export interface SmartScheduleUnavailable {
  available: false;
  publishedWithMetrics: number;
  required: number;
  reason: string;
}

export type SmartScheduleResult = SmartScheduleSuggestion | SmartScheduleUnavailable;

interface LocalDateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  dow: number;
}

interface HourBucketStats {
  hour: number;
  medianEngagement: number;
  sampleCount: number;
}

export function median(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid] ?? 0;
  }
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

const DOW_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function getLocalParts(iso: string, timeZone: string): LocalDateTimeParts {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    weekday: 'short',
    hour12: false,
  }).formatToParts(new Date(iso));

  const read = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '0';

  const hourRaw = Number(read('hour'));
  return {
    year: Number(read('year')),
    month: Number(read('month')),
    day: Number(read('day')),
    hour: hourRaw === 24 ? 0 : hourRaw,
    minute: Number(read('minute')),
    dow: DOW_MAP[read('weekday')] ?? 0,
  };
}

export function makeZonedDate(
  timeZone: string,
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): Date {
  let low = Date.UTC(year, month - 1, day) - 36 * 60 * 60 * 1000;
  let high = Date.UTC(year, month - 1, day) + 36 * 60 * 60 * 1000;
  const targetKey = year * 1_000_000 + month * 10_000 + day * 100 + hour;

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const local = getLocalParts(new Date(mid).toISOString(), timeZone);
    const key = local.year * 1_000_000 + local.month * 10_000 + local.day * 100 + local.hour;

    if (
      local.year === year &&
      local.month === month &&
      local.day === day &&
      local.hour === hour &&
      local.minute === minute
    ) {
      return new Date(mid);
    }

    if (key < targetKey) {
      low = mid + 60_000;
    } else {
      high = mid - 60_000;
    }
  }

  throw new Error('Could not resolve local datetime');
}

export function listEngagementSamples(projectId: string, lookbackDays = SMART_SCHEDULE_LOOKBACK_DAYS): EngagementSample[] {
  const cutoff = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000).toISOString();
  const rows = getDb()
    .prepare(`
      SELECT
        cd.published_at AS publishedAt,
        dm.likes AS likes,
        dm.retweets AS retweets,
        dm.replies AS replies
      FROM channel_deliveries cd
      JOIN content_items ci ON ci.id = cd.content_item_id
      JOIN delivery_metrics dm ON dm.id = (
        SELECT id FROM delivery_metrics
        WHERE channel_delivery_id = cd.id
        ORDER BY fetched_at DESC
        LIMIT 1
      )
      WHERE ci.project_id = ?
        AND cd.status = 'published'
        AND cd.published_at IS NOT NULL
        AND cd.published_at >= ?
    `)
    .all(projectId, cutoff) as Array<{
      publishedAt: string;
      likes: number | null;
      retweets: number | null;
      replies: number | null;
    }>;

  return rows.map((row) => ({
    publishedAt: row.publishedAt,
    engagement: (row.likes ?? 0) + (row.retweets ?? 0) + (row.replies ?? 0),
  }));
}

export function getSmartScheduleAvailability(projectId: string): SmartScheduleAvailability {
  const publishedWithMetrics = countPublishedDeliveriesWithMetrics(projectId);
  return {
    available: publishedWithMetrics >= SMART_SCHEDULE_MIN_DELIVERIES,
    publishedWithMetrics,
    required: SMART_SCHEDULE_MIN_DELIVERIES,
  };
}

export function pickBestHourForDay(
  samples: EngagementSample[],
  timeZone: string,
  dayOfWeek: number,
): HourBucketStats | null {
  const hourBuckets = new Map<number, number[]>();

  for (const sample of samples) {
    const local = getLocalParts(sample.publishedAt, timeZone);
    if (local.dow !== dayOfWeek) {
      continue;
    }
    const bucket = hourBuckets.get(local.hour) ?? [];
    bucket.push(sample.engagement);
    hourBuckets.set(local.hour, bucket);
  }

  let best: HourBucketStats | null = null;
  for (const [hour, engagements] of hourBuckets) {
    const stats: HourBucketStats = {
      hour,
      medianEngagement: median(engagements),
      sampleCount: engagements.length,
    };
    if (
      !best ||
      stats.medianEngagement > best.medianEngagement ||
      (stats.medianEngagement === best.medianEngagement && stats.sampleCount > best.sampleCount)
    ) {
      best = stats;
    }
  }

  return best;
}

export function pickBestDayOfWeek(
  samples: EngagementSample[],
  timeZone: string,
): { dayOfWeek: number; hour: number; medianEngagement: number; sampleCount: number } | null {
  let best: { dayOfWeek: number; hour: number; medianEngagement: number; sampleCount: number } | null = null;

  for (let dow = 0; dow < 7; dow += 1) {
    const hourStats = pickBestHourForDay(samples, timeZone, dow);
    if (!hourStats) {
      continue;
    }
    const candidate = {
      dayOfWeek: dow,
      hour: hourStats.hour,
      medianEngagement: hourStats.medianEngagement,
      sampleCount: hourStats.sampleCount,
    };
    if (
      !best ||
      candidate.medianEngagement > best.medianEngagement ||
      (candidate.medianEngagement === best.medianEngagement && candidate.sampleCount > best.sampleCount)
    ) {
      best = candidate;
    }
  }

  return best;
}

function isDailyCapReached(projectId: string, utcDate: Date): boolean {
  const project = getProjectById(projectId);
  if (!project) {
    return true;
  }

  const start = new Date(utcDate);
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);

  const row = getDb()
    .prepare(`
      SELECT COUNT(*) AS count
      FROM channel_deliveries cd
      JOIN content_items ci ON ci.id = cd.content_item_id
      WHERE ci.project_id = ?
        AND cd.status = 'published'
        AND cd.published_at >= ?
        AND cd.published_at < ?
    `)
    .get(projectId, start.toISOString(), end.toISOString()) as { count: number };

  return row.count >= project.max_posts_per_day;
}

function findNextSlot(
  projectId: string,
  timeZone: string,
  targetDow: number,
  targetHour: number,
  afterMs: number,
): Date | null {
  const project = getProjectById(projectId);
  if (!project) {
    return null;
  }

  let cursor = new Date(Math.max(afterMs, Date.now() + 60_000));
  for (let attempt = 0; attempt < 21 * 24; attempt += 1) {
    const local = getLocalParts(cursor.toISOString(), timeZone);
    if (local.dow === targetDow) {
      try {
        const slot = makeZonedDate(timeZone, local.year, local.month, local.day, targetHour, 0);
        if (slot.getTime() > Date.now()) {
          if (!isDailyCapReached(projectId, slot)) {
            return slot;
          }
        }
      } catch {
        // * Skip invalid local datetime combinations and continue searching.
      }
    }
    cursor = new Date(cursor.getTime() + 60 * 60 * 1000);
  }

  return null;
}

export function suggestScheduleTime(input: {
  projectId: string;
  timeZone: string;
  referenceDate?: string;
}): SmartScheduleResult {
  const availability = getSmartScheduleAvailability(input.projectId);
  if (!availability.available) {
    return {
      available: false,
      publishedWithMetrics: availability.publishedWithMetrics,
      required: availability.required,
      reason: `Need at least ${availability.required} published posts with metrics (currently ${availability.publishedWithMetrics}).`,
    };
  }

  const samples = listEngagementSamples(input.projectId);
  if (samples.length === 0) {
    return {
      available: false,
      publishedWithMetrics: availability.publishedWithMetrics,
      required: availability.required,
      reason: 'No engagement history in the last 30 days.',
    };
  }

  let targetDow: number;
  let targetHour: number;
  let medianEngagement: number;
  let sampleCount: number;

  if (input.referenceDate) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.referenceDate);
    if (!match) {
      return {
        available: false,
        publishedWithMetrics: availability.publishedWithMetrics,
        required: availability.required,
        reason: 'Invalid reference date.',
      };
    }

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const referenceLocal = getLocalParts(new Date(Date.UTC(year, month - 1, day, 12)).toISOString(), input.timeZone);
    targetDow = referenceLocal.dow;

    const hourStats = pickBestHourForDay(samples, input.timeZone, targetDow);
    if (!hourStats) {
      return {
        available: false,
        publishedWithMetrics: availability.publishedWithMetrics,
        required: availability.required,
        reason: `Not enough history for ${DOW_LABELS[targetDow] ?? 'that day'}.`,
      };
    }
    targetHour = hourStats.hour;
    medianEngagement = hourStats.medianEngagement;
    sampleCount = hourStats.sampleCount;

    try {
      const sameDaySlot = makeZonedDate(input.timeZone, year, month, day, targetHour, 0);
      if (sameDaySlot.getTime() > Date.now() && !isDailyCapReached(input.projectId, sameDaySlot)) {
        return {
          available: true,
          suggestedAt: sameDaySlot.toISOString(),
          dayOfWeek: targetDow,
          dayLabel: DOW_LABELS[targetDow] ?? 'Unknown',
          hour: targetHour,
          engagementMedian: medianEngagement,
          sampleCount,
        };
      }
    } catch {
      // * Fall through to the next matching day-of-week slot.
    }

    const slot = findNextSlot(
      input.projectId,
      input.timeZone,
      targetDow,
      targetHour,
      makeZonedDate(input.timeZone, year, month, day, 0, 0).getTime(),
    );
    if (!slot) {
      return {
        available: false,
        publishedWithMetrics: availability.publishedWithMetrics,
        required: availability.required,
        reason: 'No available slot found within the next three weeks.',
      };
    }

    return {
      available: true,
      suggestedAt: slot.toISOString(),
      dayOfWeek: targetDow,
      dayLabel: DOW_LABELS[targetDow] ?? 'Unknown',
      hour: targetHour,
      engagementMedian: medianEngagement,
      sampleCount,
    };
  } else {
    const bestDay = pickBestDayOfWeek(samples, input.timeZone);
    if (!bestDay) {
      return {
        available: false,
        publishedWithMetrics: availability.publishedWithMetrics,
        required: availability.required,
        reason: 'Could not derive a schedule suggestion from history.',
      };
    }
    targetDow = bestDay.dayOfWeek;
    targetHour = bestDay.hour;
    medianEngagement = bestDay.medianEngagement;
    sampleCount = bestDay.sampleCount;
  }

  const slot = findNextSlot(input.projectId, input.timeZone, targetDow, targetHour, Date.now());
  if (!slot) {
    return {
      available: false,
      publishedWithMetrics: availability.publishedWithMetrics,
      required: availability.required,
      reason: 'No available slot found within the next three weeks.',
    };
  }

  return {
    available: true,
    suggestedAt: slot.toISOString(),
    dayOfWeek: targetDow,
    dayLabel: DOW_LABELS[targetDow] ?? 'Unknown',
    hour: targetHour,
    engagementMedian: medianEngagement,
    sampleCount,
  };
}

export function dayLabel(dayOfWeek: number): string {
  return DOW_LABELS[dayOfWeek] ?? 'Unknown';
}

import type { ContentItemStatus } from '@/lib/domain/aggregate-status';

export interface CalendarDeliveryDto {
  id: string;
  status: string;
  connectionId: string;
  displayName: string | null;
  provider: string;
  externalPostId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
}

export interface CalendarEventDto {
  id: string;
  title: string;
  start: string;
  status: ContentItemStatus;
  body: string;
  deliveries: CalendarDeliveryDto[];
  mediaThumbUrl: string | null;
  mediaCount: number;
}

export interface ConnectionStatusDto {
  id: string;
  provider: string;
  displayName: string | null;
  status: string;
  tokenExpiresAt: string | null;
  dot: 'ok' | 'warn' | 'err' | 'off';
  action: 'none' | 'fix' | 'connect';
}

export interface DraftDto {
  id: string;
  body: string;
  createdAt: string;
}

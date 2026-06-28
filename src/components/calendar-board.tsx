'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DatesSetArg, EventContentArg, EventDropArg, EventInput } from '@fullcalendar/core';
import interactionPlugin from '@fullcalendar/interaction';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import FullCalendar from '@fullcalendar/react';

import { statusClassName } from '@/lib/calendar/presentation';
import type { CalendarEventDto } from '@/lib/calendar/types';

interface CalendarBoardProps {
  projectId: string;
  reloadToken?: number;
  onError: (message: string) => void;
  onEventSelect: (contentItemId: string) => void;
}

function formatEventMeta(event: CalendarEventDto): string {
  const time = new Date(event.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const handles = event.deliveries
    .map((d) => d.displayName ?? d.provider)
    .filter(Boolean)
    .join(', ');
  const channelSuffix =
    event.deliveries.length > 1 ? `${event.deliveries.length} channels` : null;
  if (channelSuffix && handles) {
    return `${time} · ${channelSuffix} · ${handles}`;
  }
  if (channelSuffix) {
    return `${time} · ${channelSuffix}`;
  }
  return handles ? `${time} · ${handles}` : time;
}

function renderEventContent(arg: EventContentArg) {
  const props = arg.event.extendedProps as CalendarEventDto;
  const extraCount = props.mediaCount > 1 ? props.mediaCount - 1 : 0;
  const partial =
    props.status === 'partial'
      ? `${props.deliveries.filter((d) => d.status === 'published').length}/${props.deliveries.length}`
      : null;

  return (
    <div className={`fc-custom-event ${statusClassName(props.status)}`}>
      {props.mediaThumbUrl ? (
        <div className="fc-event-thumb-wrap">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt="" className="fc-event-thumb" src={props.mediaThumbUrl} />
          {extraCount > 0 ? <span className="fc-event-thumb-more">+{extraCount}</span> : null}
        </div>
      ) : null}
      <div className="fc-event-text">
        <div className="fc-event-title">
          {arg.event.title}
          {partial ? <span className="fc-event-badge">{partial}</span> : null}
          {props.status === 'failed' ? <span className="fc-event-badge">retry</span> : null}
        </div>
        <div className="fc-event-meta">{formatEventMeta(props)}</div>
      </div>
    </div>
  );
}

export function CalendarBoard({
  projectId,
  reloadToken = 0,
  onError,
  onEventSelect,
}: CalendarBoardProps) {
  const calendarRef = useRef<FullCalendar | null>(null);
  const [events, setEvents] = useState<EventInput[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [initialView, setInitialView] = useState<'dayGridMonth' | 'timeGridWeek'>('dayGridMonth');
  const rangeRef = useRef<{ start: Date; end: Date } | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023px)');
    setInitialView(mq.matches ? 'timeGridWeek' : 'dayGridMonth');
  }, []);

  const loadEvents = useCallback(
    async (start: Date, end: Date) => {
      const params = new URLSearchParams({
        start: start.toISOString(),
        end: end.toISOString(),
      });
      const res = await fetch(`/api/projects/${projectId}/calendar?${params}`);
      const data = (await res.json()) as { events?: CalendarEventDto[]; error?: string };
      if (!res.ok) {
        onError(data.error ?? 'Failed to load calendar');
        return;
      }
      setEvents(
        (data.events ?? []).map((event) => ({
          id: event.id,
          title: event.title,
          start: event.start,
          extendedProps: event,
          classNames: [statusClassName(event.status)],
          editable: !['published', 'cancelled'].includes(event.status),
        })),
      );
      setLoaded(true);
    },
    [projectId, onError],
  );

  const handleDatesSet = useCallback(
    (arg: DatesSetArg) => {
      rangeRef.current = { start: arg.start, end: arg.end };
      void loadEvents(arg.start, arg.end);
    },
    [loadEvents],
  );

  useEffect(() => {
    if (rangeRef.current) {
      void loadEvents(rangeRef.current.start, rangeRef.current.end);
    }
  }, [reloadToken, loadEvents]);

  const handleEventDrop = useCallback(
    async (info: EventDropArg) => {
      const scheduledAt = info.event.start?.toISOString();
      if (!scheduledAt) {
        info.revert();
        return;
      }

      const res = await fetch(`/api/content/${info.event.id}/schedule`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scheduledAt }),
      });

      if (!res.ok) {
        info.revert();
        const data = (await res.json()) as { error?: string };
        onError(data.error ?? 'Could not reschedule');
      }
    },
    [onError],
  );

  return (
    <div className="calendar-board">
      {loaded && events.length === 0 ? (
        <p className="calendar-empty-hint">This week is open — schedule your first post.</p>
      ) : null}
      <FullCalendar
        ref={calendarRef}
        plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
        initialView={initialView}
        headerToolbar={{
          left: 'prev,next today',
          center: 'title',
          right: 'dayGridMonth,timeGridWeek',
        }}
        height="auto"
        events={events}
        datesSet={handleDatesSet}
        editable
        eventClick={(info) => {
          info.jsEvent.preventDefault();
          onEventSelect(info.event.id);
        }}
        eventDrop={handleEventDrop}
        eventContent={renderEventContent}
        nowIndicator
        slotMinTime="06:00:00"
        allDaySlot={false}
      />
    </div>
  );
}

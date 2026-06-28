'use client';

import { useEffect, useMemo, useState } from 'react';

import { statusClassName } from '@/lib/calendar/presentation';
import type { ContentItemStatus } from '@/lib/domain/aggregate-status';

interface ConnectionOption {
  id: string;
  displayName: string | null;
  status: string;
}

interface DeliveryDetail {
  id: string;
  status: string;
  connectionId: string;
  displayName: string | null;
  provider: string;
  externalPostId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  publishedAt: string | null;
}

interface ContentDetail {
  item: {
    id: string;
    body: string;
    scheduled_at: string | null;
    status: ContentItemStatus;
  };
  deliveries: DeliveryDetail[];
}

export type ComposeDrawerMode = 'create' | 'edit';

interface ComposeDrawerProps {
  open: boolean;
  mode: ComposeDrawerMode;
  projectId: string;
  contentItemId?: string | null;
  initialBody?: string;
  onClose: () => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
}

function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function defaultScheduleLocal(): string {
  const defaultSchedule = new Date(Date.now() + 60 * 60 * 1000);
  return toLocalInput(defaultSchedule.toISOString());
}

function parseScheduledLocal(value: string): string {
  if (!value.trim()) {
    throw new Error('Pick a schedule date and time.');
  }
  const ms = new Date(value).getTime();
  if (Number.isNaN(ms)) {
    throw new Error('Invalid schedule date.');
  }
  if (ms <= Date.now()) {
    throw new Error('Schedule time must be in the future.');
  }
  return new Date(value).toISOString();
}

function providerLabel(provider: string): string {
  return provider === 'twitter' ? 'X (Twitter)' : provider;
}

function deliveryStatusLabel(status: string): string {
  switch (status) {
    case 'published':
      return 'Published';
    case 'failed':
      return 'Failed';
    case 'publishing':
      return 'Publishing';
    case 'pending':
      return 'Pending';
    case 'skipped':
      return 'Skipped';
    default:
      return status;
  }
}

export function ComposeDrawer({
  open,
  mode,
  projectId,
  contentItemId = null,
  initialBody = '',
  onClose,
  onSuccess,
  onError,
}: ComposeDrawerProps) {
  const [body, setBody] = useState('');
  const [scheduledLocal, setScheduledLocal] = useState(defaultScheduleLocal);
  const [connectionIds, setConnectionIds] = useState<string[]>([]);
  const [connections, setConnections] = useState<ConnectionOption[]>([]);
  const [detail, setDetail] = useState<ContentDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formMessage, setFormMessage] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [smartScheduleAvailable, setSmartScheduleAvailable] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestHint, setSuggestHint] = useState<string | null>(null);

  const isEdit = mode === 'edit' && Boolean(contentItemId);
  const itemStatus = detail?.item.status;
  const isEditable = !itemStatus || !['published', 'cancelled', 'publishing'].includes(itemStatus);

  const lockedConnectionIds = useMemo(
    () =>
      new Set(
        (detail?.deliveries ?? [])
          .filter((d) => d.status === 'published')
          .map((d) => d.connectionId),
      ),
    [detail],
  );

  useEffect(() => {
    if (!open || !projectId) return;

    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    void fetch(`/api/projects/${projectId}/suggest-time?timezone=${encodeURIComponent(timeZone)}`)
      .then((res) => res.json())
      .then((data: { availability?: { available?: boolean } }) => {
        setSmartScheduleAvailable(Boolean(data.availability?.available));
      })
      .catch(() => {
        setSmartScheduleAvailable(false);
      });
  }, [open, projectId]);

  useEffect(() => {
    if (!open || !projectId) return;

    void fetch(`/api/projects/${projectId}/connections`)
      .then((res) => res.json())
      .then((data: { connections: ConnectionOption[] }) => {
        const active = (data.connections ?? []).filter((c) => c.status === 'active');
        setConnections(active);
      });
  }, [open, projectId]);

  useEffect(() => {
    if (!open) {
      setDetail(null);
      setFormMessage(null);
      setSuggestHint(null);
      return;
    }

    if (isEdit && contentItemId) {
      setLoading(true);
      void fetch(`/api/content/${contentItemId}`)
        .then(async (res) => {
          const data = (await res.json()) as ContentDetail & { error?: string };
          if (!res.ok) {
            throw new Error(data.error ?? 'Could not load post');
          }
          setDetail(data);
          setBody(data.item.body);
          setScheduledLocal(
            data.item.scheduled_at ? toLocalInput(data.item.scheduled_at) : defaultScheduleLocal(),
          );
          const deliveryConnections = data.deliveries.map((d) => d.connectionId);
          setConnectionIds(deliveryConnections);
        })
        .catch((error: unknown) => {
          onError(error instanceof Error ? error.message : 'Could not load post');
          onClose();
        })
        .finally(() => setLoading(false));
      return;
    }

    setDetail(null);
    setBody(initialBody);
    setScheduledLocal(defaultScheduleLocal());
    setConnectionIds([]);
    void fetch(`/api/projects/${projectId}/connections`)
      .then((res) => res.json())
      .then((data: { connections: ConnectionOption[] }) => {
        const active = (data.connections ?? []).filter((c) => c.status === 'active');
        setConnectionIds(active.map((c) => c.id));
      });
  }, [open, isEdit, contentItemId, initialBody, projectId, onClose, onError]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const charCount = body.length;
  const twitterLimit = 280;
  const title = isEdit ? 'Edit post' : 'Compose';

  async function submitSchedule() {
    setBusy(true);
    setFormMessage(null);
    try {
      const scheduledAt = parseScheduledLocal(scheduledLocal);
      if (isEdit && contentItemId) {
        const res = await fetch(`/api/content/${contentItemId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ body, scheduledAt, connectionIds }),
        });
        const data = (await res.json()) as { error?: string };
        if (!res.ok) {
          throw new Error(data.error ?? 'Save failed');
        }
        onSuccess('Post updated.');
      } else {
        const res = await fetch(`/api/projects/${projectId}/schedule`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ body, scheduledAt, connectionIds }),
        });
        const data = (await res.json()) as { error?: string };
        if (!res.ok) {
          throw new Error(data.error ?? 'Schedule failed');
        }
        onSuccess('Post scheduled — it will appear on the calendar.');
      }
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Schedule failed';
      setFormMessage(message);
      onError(message);
    } finally {
      setBusy(false);
    }
  }

  async function submitDraft() {
    setBusy(true);
    setFormMessage(null);
    try {
      if (isEdit && contentItemId) {
        const res = await fetch(`/api/content/${contentItemId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ body, scheduledAt: null, connectionIds }),
        });
        const data = (await res.json()) as { error?: string };
        if (!res.ok) {
          throw new Error(data.error ?? 'Save draft failed');
        }
        onSuccess('Draft saved.');
      } else {
        const res = await fetch(`/api/projects/${projectId}/draft`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ body }),
        });
        const data = (await res.json()) as { error?: string };
        if (!res.ok) {
          throw new Error(data.error ?? 'Save draft failed');
        }
        onSuccess('Draft saved — find it in the sidebar under Drafts.');
      }
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Save draft failed';
      setFormMessage(message);
      onError(message);
    } finally {
      setBusy(false);
    }
  }

  async function submitDelete() {
    if (!contentItemId) return;
    const confirmed = window.confirm(
      itemStatus === 'published'
        ? 'Remove this post from the calendar? It will stay published on X.'
        : 'Delete this post permanently?',
    );
    if (!confirmed) return;

    setBusy(true);
    try {
      const res = await fetch(`/api/content/${contentItemId}`, { method: 'DELETE' });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? 'Delete failed');
      }
      onSuccess(
        itemStatus === 'published' ? 'Post removed from calendar.' : 'Post deleted.',
      );
      onClose();
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Delete failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleRetry(deliveryId: string) {
    setRetryingId(deliveryId);
    try {
      const res = await fetch(`/api/deliveries/${deliveryId}/retry`, { method: 'POST' });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? 'Retry failed');
      }
      onSuccess('Retry queued for failed channel.');
      onClose();
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Retry failed');
    } finally {
      setRetryingId(null);
    }
  }

  function toggleConnection(id: string) {
    if (!isEditable || lockedConnectionIds.has(id)) return;
    setConnectionIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  async function applySuggestedTime() {
    if (!projectId) return;
    setSuggesting(true);
    setFormMessage(null);
    setSuggestHint(null);
    try {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const referenceDate = scheduledLocal.split('T')[0] ?? '';
      const params = new URLSearchParams({ timezone: timeZone });
      if (referenceDate) {
        params.set('referenceDate', referenceDate);
      }

      const res = await fetch(`/api/projects/${projectId}/suggest-time?${params}`);
      const data = (await res.json()) as {
        suggestion?: {
          available?: boolean;
          suggestedAt?: string;
          dayLabel?: string;
          hour?: number;
          reason?: string;
        };
      };

      const suggestion = data.suggestion;
      if (!suggestion?.available || !suggestion.suggestedAt) {
        throw new Error(suggestion?.reason ?? 'No suggestion available yet.');
      }

      setScheduledLocal(toLocalInput(suggestion.suggestedAt));
      const hourLabel = String(suggestion.hour ?? 0).padStart(2, '0');
      setSuggestHint(
        `Suggested ${suggestion.dayLabel ?? 'time'} at ${hourLabel}:00 based on median engagement.`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not suggest a time';
      setFormMessage(message);
      onError(message);
    } finally {
      setSuggesting(false);
    }
  }

  return (
    <div className="compose-overlay" onClick={onClose} role="presentation">
      <aside
        aria-label={title}
        className="compose-drawer"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
      >
        <header className="compose-header">
          <h2>{title}</h2>
          <button className="compose-close" onClick={onClose} type="button">
            Close
          </button>
        </header>

        <div className="compose-body">
          {loading ? (
            <p className="compose-loading">Loading…</p>
          ) : (
            <>
              {isEdit && detail ? (
                <p className={`compose-status-pill ${statusClassName(detail.item.status)}`}>
                  {detail.item.status}
                </p>
              ) : null}

              <div className="field">
                <label htmlFor="compose-body">Post body</label>
                <textarea
                  disabled={!isEditable}
                  id="compose-body"
                  maxLength={500}
                  onChange={(e) => setBody(e.target.value)}
                  rows={6}
                  value={body}
                />
                <p className={`compose-counter ${charCount > twitterLimit ? 'over-limit' : ''}`}>
                  {charCount}/{twitterLimit}
                </p>
              </div>

              <div className="field">
                <span className="field-label">Target connections</span>
                {connections.length === 0 ? (
                  <p className="compose-warning">
                    No Twitter connected — post will appear on the calendar but will not publish until you{' '}
                    <a href="/settings">connect in Settings</a>.
                  </p>
                ) : null}
                <div className="compose-chips">
                  {connections.length === 0 ? (
                    <p className="muted text-sm">Connect Twitter in Settings to publish when due.</p>
                  ) : (
                    connections.map((conn) => {
                      const locked = lockedConnectionIds.has(conn.id);
                      return (
                        <button
                          key={conn.id}
                          className={`compose-chip ${connectionIds.includes(conn.id) ? 'active' : ''} ${locked ? 'locked' : ''}`}
                          disabled={!isEditable || locked}
                          onClick={() => toggleConnection(conn.id)}
                          title={locked ? 'Already published to this channel' : undefined}
                          type="button"
                        >
                          {conn.displayName ?? conn.id.slice(0, 8)}
                          {locked ? ' ✓' : ''}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {isEditable ? (
                <div className="field">
                  <label htmlFor="compose-schedule">Schedule</label>
                  <div className="compose-schedule-row">
                    <input
                      id="compose-schedule"
                      onChange={(e) => {
                        setScheduledLocal(e.target.value);
                        setSuggestHint(null);
                      }}
                      type="datetime-local"
                      value={scheduledLocal}
                    />
                    {smartScheduleAvailable ? (
                      <button
                        className="btn"
                        disabled={busy || loading || suggesting}
                        onClick={() => void applySuggestedTime()}
                        type="button"
                      >
                        {suggesting ? 'Suggesting…' : 'Suggest time'}
                      </button>
                    ) : null}
                  </div>
                  {suggestHint ? <p className="compose-suggest-hint">{suggestHint}</p> : null}
                </div>
              ) : detail?.item.scheduled_at ? (
                <div className="field">
                  <span className="field-label">Scheduled</span>
                  <p className="compose-readonly">
                    {new Date(detail.item.scheduled_at).toLocaleString([], {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </p>
                </div>
              ) : null}

              {isEdit && detail && detail.deliveries.length > 0 ? (
                <section aria-label="Channel deliveries" className="compose-deliveries">
                  <span className="field-label">Channels ({detail.deliveries.length})</span>
                  {detail.deliveries.map((delivery) => (
                    <div key={delivery.id} className="compose-delivery-row">
                      <div>
                        <div className="compose-delivery-name">{providerLabel(delivery.provider)}</div>
                        <div className="compose-delivery-handle">
                          {delivery.displayName ?? delivery.connectionId.slice(0, 8)}
                        </div>
                        <div className={`compose-delivery-status status-${delivery.status}`}>
                          {deliveryStatusLabel(delivery.status)}
                        </div>
                        {delivery.errorMessage ? (
                          <p className="compose-delivery-error">{delivery.errorMessage}</p>
                        ) : null}
                      </div>
                      {delivery.status === 'failed' && !delivery.externalPostId ? (
                        <button
                          className="btn btn-sm"
                          disabled={retryingId === delivery.id}
                          onClick={() => void handleRetry(delivery.id)}
                          type="button"
                        >
                          {retryingId === delivery.id ? 'Retrying…' : 'Retry'}
                        </button>
                      ) : null}
                    </div>
                  ))}
                </section>
              ) : null}

              <div className="field">
                <span className="field-label">Media</span>
                <p className="muted text-sm">Media attach arrives in a later phase. Text-only for now.</p>
              </div>
            </>
          )}
        </div>

        <footer className="compose-footer">
          <div className="compose-footer-main">
            {formMessage ? <p className="compose-form-error">{formMessage}</p> : null}
            <div className="compose-footer-row">
          {isEdit ? (
            <button
              className="btn btn-danger"
              disabled={busy || loading}
              onClick={() => void submitDelete()}
              type="button"
            >
              Delete
            </button>
          ) : (
            <span />
          )}
          <div className="compose-footer-actions">
            {isEditable ? (
              <>
                <button
                  className="btn"
                  disabled={busy || loading || !body.trim()}
                  onClick={() => void submitDraft()}
                  type="button"
                >
                  {isEdit && itemStatus !== 'draft' ? 'Move to drafts' : 'Save draft'}
                </button>
                <button
                  className="btn btn-primary"
                  disabled={busy || loading || !body.trim()}
                  onClick={() => void submitSchedule()}
                  type="button"
                >
                  {isEdit ? 'Save changes' : 'Schedule'}
                </button>
              </>
            ) : (
              <button className="btn" disabled={busy} onClick={onClose} type="button">
                Close
              </button>
            )}
          </div>
            </div>
          </div>
        </footer>
      </aside>
    </div>
  );
}

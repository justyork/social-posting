'use client';

import { useCallback, useEffect, useState } from 'react';

import { AppShell } from '@/components/app-shell';
import type { ConnectionStatusDto } from '@/lib/calendar/types';

interface ProjectOption {
  id: string;
  name: string;
  slug: string;
}

interface AnalyticsRowDto {
  deliveryId: string;
  contentItemId: string;
  body: string;
  publishedAt: string | null;
  displayName: string | null;
  provider: string;
  externalPostId: string | null;
  impressions: number | null;
  likes: number | null;
  retweets: number | null;
  replies: number | null;
  fetchedAt: string | null;
}

interface AnalyticsSummaryDto {
  publishedPosts: number;
  withMetrics: number;
  totalImpressions: number;
  totalLikes: number;
  totalRetweets: number;
  totalReplies: number;
  lastRefreshedAt: string | null;
}

interface AnalyticsPageProps {
  projects: ProjectOption[];
  initialProjectId: string | null;
}

function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined) {
    return '—';
  }
  return value.toLocaleString();
}

function formatDate(value: string | null): string {
  if (!value) {
    return '—';
  }
  return new Date(value).toLocaleString();
}

function truncateBody(body: string): string {
  const trimmed = body.trim();
  if (trimmed.length <= 72) {
    return trimmed;
  }
  return `${trimmed.slice(0, 71)}…`;
}

export function AnalyticsPage({ projects, initialProjectId }: AnalyticsPageProps) {
  const [projectId, setProjectId] = useState(initialProjectId ?? projects[0]?.id ?? '');
  const [connections, setConnections] = useState<ConnectionStatusDto[]>([]);
  const [rows, setRows] = useState<AnalyticsRowDto[]>([]);
  const [summary, setSummary] = useState<AnalyticsSummaryDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadConnections = useCallback(async (id: string) => {
    if (!id) return;
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const end = new Date(now.getFullYear(), now.getMonth() + 2, 0).toISOString();
    const params = new URLSearchParams({ start, end });
    const res = await fetch(`/api/projects/${id}/calendar?${params}`);
    const data = (await res.json()) as { connections?: ConnectionStatusDto[] };
    setConnections(data.connections ?? []);
  }, []);

  const loadAnalytics = useCallback(async (id: string) => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${id}/analytics`);
      const data = (await res.json()) as {
        error?: string;
        rows?: AnalyticsRowDto[];
        summary?: AnalyticsSummaryDto;
      };
      if (!res.ok) {
        throw new Error(data.error ?? 'Could not load analytics');
      }
      setRows(data.rows ?? []);
      setSummary(data.summary ?? null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load analytics');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!projectId) return;
    void loadConnections(projectId);
    void loadAnalytics(projectId);
  }, [projectId, loadConnections, loadAnalytics]);

  async function refreshMetrics() {
    if (!projectId) return;
    setRefreshing(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/analytics/refresh`, { method: 'POST' });
      const data = (await res.json()) as {
        error?: string;
        rows?: AnalyticsRowDto[];
        summary?: AnalyticsSummaryDto;
      };
      if (!res.ok) {
        throw new Error(data.error ?? 'Refresh failed');
      }
      setRows(data.rows ?? []);
      setSummary(data.summary ?? null);
    } catch (refreshError) {
      setError(refreshError instanceof Error ? refreshError.message : 'Refresh failed');
    } finally {
      setRefreshing(false);
    }
  }

  if (projects.length === 0) {
    return (
      <main className="mx-auto max-w-xl p-8">
        <h1 className="text-2xl font-semibold">Analytics</h1>
        <p className="muted mt-2">Create a project first, then publish posts to see metrics.</p>
      </main>
    );
  }

  return (
    <AppShell
      connections={connections}
      onProjectChange={setProjectId}
      projects={projects}
      selectedProjectId={projectId}
      topBarExtra={
        <button
          className="btn btn-primary"
          disabled={refreshing || loading}
          onClick={() => void refreshMetrics()}
          type="button"
        >
          {refreshing ? 'Refreshing…' : 'Refresh stats'}
        </button>
      }
    >
      <div className="analytics-page">
        <div className="analytics-header">
          <div>
            <h1 className="analytics-title">Analytics</h1>
            <p className="muted analytics-subtitle">
              Latest metrics per published post. Auto-refresh every 6 hours.
            </p>
          </div>
        </div>

        {error ? (
          <div className="analytics-error" role="alert">
            <p>{error}</p>
            <button className="btn" onClick={() => void loadAnalytics(projectId)} type="button">
              Retry
            </button>
          </div>
        ) : null}

        {loading ? (
          <div aria-busy="true" className="analytics-skeleton">
            <div className="analytics-summary-skeleton" />
            <div className="analytics-table-skeleton" />
          </div>
        ) : summary && summary.publishedPosts === 0 ? (
          <div className="analytics-empty card">
            <h2 className="text-lg font-semibold">Publish first post</h2>
            <p className="muted mt-2">
              Scheduled posts appear on the calendar. After they publish, refresh stats here to pull X metrics.
            </p>
          </div>
        ) : (
          <>
            {summary ? (
              <section aria-label="Summary" className="analytics-summary">
                <div className="analytics-stat">
                  <span className="analytics-stat-label">Published</span>
                  <strong>{summary.publishedPosts}</strong>
                </div>
                <div className="analytics-stat">
                  <span className="analytics-stat-label">Impressions</span>
                  <strong>{formatNumber(summary.totalImpressions)}</strong>
                </div>
                <div className="analytics-stat">
                  <span className="analytics-stat-label">Likes</span>
                  <strong>{formatNumber(summary.totalLikes)}</strong>
                </div>
                <div className="analytics-stat">
                  <span className="analytics-stat-label">Retweets</span>
                  <strong>{formatNumber(summary.totalRetweets)}</strong>
                </div>
                <div className="analytics-stat">
                  <span className="analytics-stat-label">Replies</span>
                  <strong>{formatNumber(summary.totalReplies)}</strong>
                </div>
                <div className="analytics-stat analytics-stat-wide">
                  <span className="analytics-stat-label">Last refreshed</span>
                  <strong>{formatDate(summary.lastRefreshedAt)}</strong>
                </div>
              </section>
            ) : null}

            <section aria-label="Published posts" className="analytics-table-wrap card">
              <table className="analytics-table">
                <thead>
                  <tr>
                    <th scope="col">Post</th>
                    <th scope="col">Channel</th>
                    <th scope="col">Published</th>
                    <th scope="col">Impr.</th>
                    <th scope="col">Likes</th>
                    <th scope="col">RTs</th>
                    <th scope="col">Replies</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.deliveryId}>
                      <td className="analytics-post-cell">{truncateBody(row.body)}</td>
                      <td>{row.displayName ?? row.provider}</td>
                      <td>{formatDate(row.publishedAt)}</td>
                      <td>{formatNumber(row.impressions)}</td>
                      <td>{formatNumber(row.likes)}</td>
                      <td>{formatNumber(row.retweets)}</td>
                      <td>{formatNumber(row.replies)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {summary && summary.withMetrics < summary.publishedPosts ? (
                <p className="analytics-partial muted">
                  Some posts have no metrics yet — click Refresh stats to fetch from X.
                </p>
              ) : null}
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}

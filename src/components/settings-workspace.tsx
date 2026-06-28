'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';

interface Project {
  id: string;
  name: string;
  slug: string;
}

interface Connection {
  id: string;
  provider: string;
  displayName: string | null;
  status: string;
}

interface ProjectWebhook {
  id: string;
  url: string;
  events: string[];
  createdAt: string;
}

interface SettingsWorkspaceProps {
  projects: Project[];
  initialProjectId: string | null;
  initialConnections: Connection[];
  oauthStatus: string | null;
  oauthReason: string | null;
}

export function SettingsWorkspace({
  projects,
  initialProjectId,
  initialConnections,
  oauthStatus,
  oauthReason,
}: SettingsWorkspaceProps) {
  const router = useRouter();
  const [projectId, setProjectId] = useState(initialProjectId ?? projects[0]?.id ?? '');
  const [connections, setConnections] = useState(initialConnections);
  const [webhooks, setWebhooks] = useState<ProjectWebhook[]>([]);
  const [lastWebhookSecret, setLastWebhookSecret] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(
    oauthStatus === 'connected'
      ? 'Twitter connected successfully.'
      : oauthStatus === 'error'
        ? `OAuth failed: ${oauthReason ?? 'unknown'}`
        : null,
  );
  const [busy, setBusy] = useState(false);

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === projectId) ?? null,
    [projects, projectId],
  );

  async function refreshConnections(id: string) {
    const res = await fetch(`/api/projects/${id}/connections`);
    const data = (await res.json()) as { connections: Connection[] };
    setConnections(data.connections ?? []);
  }

  async function refreshWebhooks(id: string) {
    const res = await fetch(`/api/projects/${id}/webhooks`);
    const data = (await res.json()) as { webhooks?: ProjectWebhook[] };
    setWebhooks(data.webhooks ?? []);
  }

  async function createProject(formData: FormData) {
    setBusy(true);
    setMessage(null);
    try {
      const name = String(formData.get('name') ?? '').trim();
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      if (!res.ok) {
        throw new Error('Failed to create project');
      }
      router.refresh();
      setMessage('Project created.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Create failed');
    } finally {
      setBusy(false);
    }
  }

  async function saveProviderConfig(formData: FormData) {
    if (!projectId) return;
    setBusy(true);
    setMessage(null);
    try {
      const clientId = String(formData.get('clientId') ?? '').trim();
      const clientSecret = String(formData.get('clientSecret') ?? '').trim();
      const res = await fetch(`/api/projects/${projectId}/provider-config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId, clientSecret }),
      });
      if (!res.ok) {
        throw new Error('Failed to save Twitter app credentials');
      }
      setMessage('Twitter app credentials saved.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  }

  async function scheduleTestPost(formData: FormData) {
    if (!projectId) return;
    setBusy(true);
    setMessage(null);
    try {
      const body = String(formData.get('body') ?? '').trim();
      const minutes = Number(formData.get('minutes') ?? '1');
      const scheduledAt = new Date(Date.now() + minutes * 60_000).toISOString();
      const res = await fetch(`/api/projects/${projectId}/schedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body, scheduledAt }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? 'Schedule failed');
      }
      setMessage(`Scheduled for ${scheduledAt}. Worker will publish within ~60s.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Schedule failed');
    } finally {
      setBusy(false);
    }
  }

  async function connectManualTokens(formData: FormData) {
    if (!projectId) return;
    setBusy(true);
    setMessage(null);
    try {
      const accessToken = String(formData.get('accessToken') ?? '').trim();
      const refreshToken = String(formData.get('refreshToken') ?? '').trim();
      const expiresInRaw = String(formData.get('expiresInSeconds') ?? '').trim();
      const res = await fetch(`/api/projects/${projectId}/connections/manual`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accessToken,
          refreshToken: refreshToken || undefined,
          expiresInSeconds: expiresInRaw ? Number(expiresInRaw) : undefined,
        }),
      });
      const data = (await res.json()) as { error?: string; displayName?: string };
      if (!res.ok) {
        throw new Error(data.error ?? 'Manual connect failed');
      }
      await refreshConnections(projectId);
      setMessage(`Connected ${data.displayName ?? 'Twitter account'} via manual tokens.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Manual connect failed');
    } finally {
      setBusy(false);
    }
  }

  async function registerWebhook(formData: FormData) {
    if (!projectId) return;
    setBusy(true);
    setMessage(null);
    setLastWebhookSecret(null);
    try {
      const url = String(formData.get('url') ?? '').trim();
      const res = await fetch(`/api/projects/${projectId}/webhooks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url,
          events: ['delivery.published', 'delivery.failed', 'content.partial'],
        }),
      });
      const data = (await res.json()) as { error?: string; secret?: string };
      if (!res.ok) {
        throw new Error(data.error ?? 'Webhook registration failed');
      }
      setLastWebhookSecret(data.secret ?? null);
      await refreshWebhooks(projectId);
      setMessage('Webhook registered. Copy the secret now — it is shown once.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Webhook registration failed');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (projectId) {
      void refreshWebhooks(projectId);
    }
  }, [projectId]);

  return (
    <div className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 p-8">
      <div>
        <Link className="text-sm text-[var(--color-accent)] underline" href="/">
          ← Home
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">Settings</h1>
        <p className="muted mt-1">Projects, connections, agent API, and webhooks.</p>
      </div>

      {message ? <p className="card text-sm">{message}</p> : null}

      <section className="card">
        <h2 className="mb-3 text-lg font-semibold">Create project</h2>
        <form action={createProject} className="flex flex-col gap-3 sm:flex-row">
          <input
            className="flex-1 rounded-md border border-[var(--color-border)] px-3 py-2"
            name="name"
            placeholder="Personal Blog"
            required
          />
          <button className="btn btn-primary" disabled={busy} type="submit">
            Create
          </button>
        </form>
      </section>

      <section className="card space-y-4">
        <h2 className="text-lg font-semibold">Active project</h2>
        {projects.length === 0 ? (
          <p className="muted">Create a project first.</p>
        ) : (
          <>
            <select
              className="w-full rounded-md border border-[var(--color-border)] px-3 py-2"
              onChange={(e) => {
                const id = e.target.value;
                setProjectId(id);
                void refreshConnections(id);
              }}
              value={projectId}
            >
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name} ({project.slug})
                </option>
              ))}
            </select>

            <form action={saveProviderConfig} className="space-y-3">
              <h3 className="font-medium">Twitter Developer app</h3>
              {selectedProject ? (
                <OAuthCallbackHint projectId={selectedProject.id} />
              ) : null}
              <div className="field">
                <label htmlFor="clientId">Client ID</label>
                <input id="clientId" name="clientId" required />
              </div>
              <div className="field">
                <label htmlFor="clientSecret">Client Secret</label>
                <input id="clientSecret" name="clientSecret" required type="password" />
              </div>
              <button className="btn btn-primary" disabled={busy} type="submit">
                Save credentials
              </button>
            </form>

            <div className="space-y-2">
              <h3 className="font-medium">Connections</h3>
              {connections.length === 0 ? (
                <p className="muted text-sm">No Twitter account connected yet.</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {connections.map((conn) => (
                    <li key={conn.id}>
                      {conn.displayName ?? conn.provider}{' '}
                      <span className={conn.status === 'active' ? 'status-ok' : 'status-err'}>
                        ({conn.status})
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {selectedProject ? (
                <a
                  className="btn btn-primary inline-flex"
                  href={`/api/projects/${selectedProject.id}/auth/twitter`}
                >
                  Connect Twitter (OAuth)
                </a>
              ) : null}
            </div>

            <form action={connectManualTokens} className="space-y-3 border-t border-[var(--color-border)] pt-4">
              <h3 className="font-medium">Connect with tokens (dev workaround)</h3>
              <p className="muted text-sm">
                Paste OAuth 2.0 user access token (and optional refresh token) from Postman or{' '}
                <code className="text-xs">npm run twitter:pkce -- --project {selectedProject?.slug ?? 'slug'}</code>.
                Needs scopes: tweet.read, tweet.write, users.read, offline.access.
              </p>
              <div className="field">
                <label htmlFor="accessToken">Access token</label>
                <input id="accessToken" name="accessToken" required type="password" />
              </div>
              <div className="field">
                <label htmlFor="refreshToken">Refresh token (optional)</label>
                <input id="refreshToken" name="refreshToken" type="password" />
              </div>
              <div className="field">
                <label htmlFor="expiresInSeconds">Expires in (seconds, optional)</label>
                <input id="expiresInSeconds" min={60} name="expiresInSeconds" placeholder="7200" type="number" />
              </div>
              <button className="btn btn-primary" disabled={busy} type="submit">
                Save tokens
              </button>
            </form>

            <form action={scheduleTestPost} className="space-y-3 border-t border-[var(--color-border)] pt-4">
              <h3 className="font-medium">Test schedule (Phase 1a gate)</h3>
              <div className="field">
                <label htmlFor="body">Post body</label>
                <textarea id="body" name="body" required rows={3} defaultValue="PostCal Phase 1a test tweet" />
              </div>
              <div className="field">
                <label htmlFor="minutes">Publish in (minutes)</label>
                <input id="minutes" min={1} name="minutes" type="number" defaultValue={1} />
              </div>
              <button className="btn btn-primary" disabled={busy} type="submit">
                Schedule post
              </button>
            </form>

            <div className="space-y-3 border-t border-[var(--color-border)] pt-4">
              <h3 className="font-medium">Agent API (Phase 1d)</h3>
              <p className="muted text-sm">
                Set <code>AGENT_API_KEY</code> in <code>.env</code>. Requests must come from localhost with header{' '}
                <code>X-API-Key</code>.
              </p>
              {selectedProject ? (
                <ul className="space-y-1 text-sm">
                  <li>
                    <code>POST /api/v1/projects/{selectedProject.id}/content</code>
                  </li>
                  <li>
                    <code>GET /api/v1/deliveries/:deliveryId</code>
                  </li>
                </ul>
              ) : null}
              {connections.length > 0 ? (
                <p className="muted text-sm">
                  Connection IDs for <code>targets</code>:{' '}
                  {connections.map((conn) => conn.id).join(', ')}
                </p>
              ) : null}
            </div>

            <form action={registerWebhook} className="space-y-3 border-t border-[var(--color-border)] pt-4">
              <h3 className="font-medium">Webhooks</h3>
              <p className="muted text-sm">
                HMAC header <code>X-Signature-256</code> over the JSON body. Events: delivery.published,
                delivery.failed, content.partial.
              </p>
              <div className="field">
                <label htmlFor="webhookUrl">Endpoint URL</label>
                <input id="webhookUrl" name="url" placeholder="https://example.com/postcal-hook" required />
              </div>
              <button className="btn btn-primary" disabled={busy} type="submit">
                Register webhook
              </button>
              {lastWebhookSecret ? (
                <p className="text-sm">
                  Secret (save now): <code>{lastWebhookSecret}</code>
                </p>
              ) : null}
              {webhooks.length > 0 ? (
                <ul className="space-y-1 text-sm">
                  {webhooks.map((hook) => (
                    <li key={hook.id}>
                      {hook.url}{' '}
                      <span className="muted">({hook.events.join(', ')})</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted text-sm">No webhooks registered for this project.</p>
              )}
            </form>
          </>
        )}
      </section>
    </div>
  );
}

function OAuthCallbackHint({ projectId }: { projectId: string }) {
  const [callbackUrl, setCallbackUrl] = useState<string | null>(null);

  useEffect(() => {
    setCallbackUrl(`${window.location.origin}/api/projects/${projectId}/auth/callback`);
  }, [projectId]);

  if (!callbackUrl) return null;

  return (
    <div className="oauth-callback-hint">
      <p className="oauth-callback-label">X Developer Portal checklist</p>
      <ol className="oauth-checklist">
        <li>User authentication → Set up → OAuth 2.0 enabled</li>
        <li>Type of App: <strong>Web App</strong> (confidential client)</li>
        <li>App permissions: <strong>Read and write</strong></li>
        <li>Website URL: <code>{typeof window !== 'undefined' ? window.location.origin : '…'}</code></li>
        <li>
          Callback URL (exact match):
          <code className="oauth-callback-url">{callbackUrl}</code>
        </li>
        <li>Use OAuth 2.0 <strong>Client ID</strong> + <strong>Client Secret</strong> (not API Key / Secret v1)</li>
      </ol>
      <p className="muted text-sm">
        If OAuth still fails on X, use <strong>Connect with tokens</strong> below or run{' '}
        <code>npm run twitter:pkce -- --project …</code> in terminal.
      </p>
    </div>
  );
}

# TODOS

Source of truth for schema: CEO plan `~/.gstack/projects/social-posting/ceo-plans/2026-06-27-content-calendar-platform.md` (supersedes `York-main-design-20260627-203006.md`).

## Social Posting — Schema (P0)

### Initial migration: platform schema

**What:** SQLite migration with `workspaces`, `projects`, `connections`, `content_items`, `channel_deliveries`, `post_media`, `delivery_metrics`, `webhooks`, `webhook_deliveries`, `oauth_states`, `idempotency_keys` and indexes per CEO plan.

**Why:** Greenfield scaffold must match modular monolith domain model, not superseded `accounts`/`posts` tables.

**Context:** CEO plan §v1 Schema + `project_provider_configs` table (eng review D1). Worker indexes: `idx_content_scheduled`, `idx_deliveries_by_item`, `idx_content_project_schedule`.

**Effort:** M → S (with CC)
**Priority:** P0
**Depends on:** Next.js project scaffold

**Status:** DONE (2026-06-28 Phase 1a scaffold)

### oauth_states table (PKCE)

**What:** Store OAuth PKCE `code_verifier`, `state`, `project_id`, TTL between authorize redirect and callback.

**Why:** OAuth callback cannot exchange code without temporary state.

**Context:** Fields per CEO plan. Delete row after successful callback or on expiry. Scoped to `project_id` (per-project Twitter app).

**Effort:** S
**Priority:** P0
**Depends on:** Initial migration

### idempotency_keys table (agent API)

**What:** `Idempotency-Key` → `content_item_id` mapping with 24h TTL.

**Why:** Agent retries must not create duplicate ContentItems or ChannelDeliveries.

**Context:** Route: `POST /api/v1/projects/:projectId/content`. On duplicate key within TTL, return existing response.

**Effort:** S
**Priority:** P0
**Depends on:** Initial migration

## Social Posting — Provider / Worker (P1)

### Document Twitter media upload pipeline (INIT → APPEND → FINALIZE)

**What:** TwitterProvider spec for chunked media upload and `processing_info` poll for GIF/video.

**Why:** Eng review flagged oversimplified media path. v1 UI: images only; pipeline spec'd for future types.

**Context:** `twitter-api-v2` handles chunking; agent `mediaUrl` fetch stores to `post_media` first. Reference: POST /2/media/upload.

**Effort:** S
**Priority:** P1
**Depends on:** TwitterProvider module

### Update eng review test plan routes

**What:** Replace `/queue` with calendar-first IA (`/` calendar, `/compose` drawer, `/analytics`, `/settings`).

**Why:** CEO plan supersedes queue-list UI; test plan still references old routes.

**Context:** Done in `York-main-eng-review-test-plan-20260627-223000.md`.

**Effort:** S
**Priority:** P1
**Depends on:** CEO plan approved

**Status:** DONE (2026-06-27 eng review)

## Social Posting — Deferred (from CEO expansion ceremony)

### Media library per project

**What:** Reusable `media_assets` table with hash dedup; sidebar picker in compose.

**Why:** Deferred in CEO review D7 — v1 uses per-post `post_media` + agent `mediaUrl`.

**Effort:** M
**Priority:** P2
**Depends on:** v1 publish with media working

### Content templates with {{variables}}

**What:** `content_templates` table; compose dropdown; agent `templateId` + vars.

**Effort:** S
**Priority:** P2
**Depends on:** Compose UI stable

### RSS/URL → draft pipeline

**What:** `feed_sources` + cron fetch → draft ContentItems.

**Effort:** L
**Priority:** P2
**Depends on:** Agent API stable

### Draft approval inbox

**What:** Agent-created drafts require explicit user approve-before-schedule workflow.

**Why:** In platonic ideal vision but explicitly deferred from v1 scope.

**Effort:** M
**Priority:** P2
**Depends on:** Agent API + calendar UI

### Generate calendar UI mockups (gstack designer)

**What:** Run gstack designer variants for calendar home screen after OpenAI API key setup.

**Why:** plan-design-review skipped mockups — `design setup` required.

**Context:** Brief in CEO plan Design Addendum. Command: `~/.claude/skills/gstack/design/dist/design setup` then re-run `/plan-design-review`.

**Effort:** S
**Priority:** P2
**Depends on:** OPENAI_API_KEY

## Social Posting — Phase 1b Calendar UI (P0)

### Calendar home + compose drawer + DnD reschedule

**What:** FullCalendar month/week views, app shell with Connections sidebar, compose drawer (480px), drag-and-drop reschedule via PATCH.

**Why:** Calendar-first IA per approved Blueprint wireframe; replaces Phase 1a placeholder home.

**Gate:** `/` → Compose → Schedule → event on calendar → drag to new slot → PATCH succeeds.

**Effort:** L
**Priority:** P0
**Depends on:** Phase 1a scaffold

**Status:** DONE (2026-06-28) — build + 7 tests pass; media thumb URL deferred until media serve route.

**Deferred from 1b:** mobile long-press reschedule picker.

## Social Posting — Phase 1c Cross-post + Partial UX (P0)

### N deliveries, partial status, per-channel retry

**What:** Cross-post to multiple connections, partial badge on calendar cards, event detail popover with per-channel Retry, `POST /api/deliveries/[id]/retry`.

**Why:** Core multi-channel value; CEO plan D13 partial publish retry.

**Gate:** Schedule to 2 connections → partial failure shows amber badge → Retry failed channel only.

**Effort:** M
**Priority:** P0
**Depends on:** Phase 1b calendar UI

**Status:** DONE (2026-06-28)

## Social Posting — Phase 1d Agent API + Webhooks (P0)

### Agent API, idempotency, outbound webhooks

**What:** `POST /api/v1/projects/:projectId/content`, `GET /api/v1/deliveries/:id`, idempotency keys (24h), webhook registration + HMAC dispatch on publish/fail/partial.

**Why:** Fire-and-forget agent pipeline per CEO plan.

**Gate:** Agent creates scheduled content → worker publishes → webhook callback received.

**Effort:** M
**Priority:** P0
**Depends on:** Phase 1c cross-post UX

**Status:** DONE (2026-06-28)

## Social Posting — Phase 1e Analytics (P0)

### Metrics batch refresh + dashboard

**What:** TwitterProvider.fetchMetrics, delivery_metrics upsert, 6h worker cron, `/analytics` dashboard with manual refresh.

**Why:** Closed feedback loop per CEO plan.

**Gate:** Published post shows impressions/likes after refresh.

**Effort:** M
**Priority:** P0
**Depends on:** Phase 1d agent API

**Status:** DONE (2026-06-28)

## Social Posting — Phase 1f Smart Scheduling (P0)

### Suggest time from historical engagement

**What:** Median engagement hour by day-of-week (30d lookback), gate at ≥10 published deliveries with metrics, compose drawer "Suggest time" button.

**Why:** CEO plan D12 smart scheduling v1 with cold-start hidden.

**Gate:** Button appears after 10 published posts with metrics; click fills schedule picker.

**Effort:** M
**Priority:** P0
**Depends on:** Phase 1e analytics

**Status:** DONE (2026-06-28)

## Completed

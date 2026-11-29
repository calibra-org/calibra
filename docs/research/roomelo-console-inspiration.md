# Roomelo's operator console vs Calibra's: what to take, what to beat

Read-only study (2026-11-29) of Roomelo's operator console: `apps/control` (a Fastify API that also serves the console), the console UI in `apps/dashboard/src/app/console` + `src/pages`, and the per-cell collector in `apps/server/src/cell/monitor`. Calibra's side is `apps/platform` + `/api/v1/platform/*`. Ideas only, no code was copied.

Roomelo is a chat SaaS that runs on "cells" (several hosts, one database per tenant). Calibra is one box with a shared Postgres and row-level security. That difference shapes which ideas carry over.

## Feature by feature

**Overview / health**
- **Roomelo:** stat tiles plus a "needs attention" list assembled in the browser from 3 queries, each row deep-linking to the tab that fixes it. Infra tiles show the worst cell and the top 5 tenants by CPU / memory.
- **Calibra before:** fleet overview with attention list (server-built), health distribution, billing tiles; infra header pills.
- **Gap:** no infra-to-shop link from the overview.
- **Do better:** keep the attention list server-built (one request), and link infra pressure to the shops causing it (Shops tab below).

**Infra & containers**
- **Roomelo:** collector snapshot per cell, cached 4s; cards with sparklines; "unmanaged" tenants shown but never alerted on.
- **Calibra before:** host, containers through a read-only Docker proxy, Postgres, Redis, queues, storage, backups; 60s sampler under an advisory lock, 7 days of history.
- **Gap:** at parity, and Calibra keeps longer history per metric.
- **Do better:** keep the single-sampler and read-only proxy design. Add the health-check transitions as data (incident timeline).

**Per-tenant usage & attribution**
- **Roomelo:** per-chat CPU / RSS / DB-time shares from /proc and Postgres, kept as 1-minute points for 48h and hourly for 90 days. DB size and uploads are measured on demand only: `pg_database_size` plus an **uncached recursive folder walk polled every 30s**.
- **Calibra before:** media bytes per shop (Storage tab) and business KPIs per shop. No request, DB or message attribution.
- **Gap:** large.
- **Do better:**
  - Persist per-shop traffic in additive 5-minute windows that every replica writes, so multiple replicas sum correctly.
  - Take an hourly usage snapshot in the sampler: DB estimate, media, jobs, messages, payments, counts.
  - State the method in the UI.
  - Bound cardinality (top 200 per window, rest folded into "other").

**Severity-aware charts**
- **Roomelo:** the whole line and fill change colour based on the **latest** value, and a red dashed line marks the threshold. Thresholds come from alert rules, shared with alerting (good), but below-threshold rules are ignored, a disabled rule still colours charts, and warning is a hard-coded 85% of the threshold.
- **Calibra before:** one accent colour; thresholds existed only for the header pills.
- **Gap:** large.
- **Do better:**
  - Colour each stretch of the line by its own level (pixel-space gradient stops placed exactly at the threshold).
  - Draw warning *and* critical lines, hatch the critical zone, mark where each breach starts (triangle = warning, octagon = critical), and spell the level out in the tooltip.
  - Show "Critical in range" in the chart header and list each band in the legend, noting "off scale" when its line is outside the plotted range.
  - Support lower-is-worse bands (health score).
  - Ship every band from the one thresholds module with the payload.

**Alerts / incidents & thresholds**
- **Roomelo:** a 30s sweep opens and auto-resolves alerts. The "held for N min" state lives in memory and resets on restart. No acknowledge, silence or notifications. A rules editor with required reasons.
- **Calibra before:** pills only; nothing kept over time.
- **Gap:** no history of what went wrong when.
- **Do better:**
  - The sampler stores only level *transitions* and re-seeds the last levels after a restart, so a deploy never re-announces an open incident.
  - Show incidents as swimlanes on the chart time axis, plus sentences giving what, when, how long and how bad.
  - Not done yet: configurable rules, acknowledge / silence, notifications.

**Logs / events / audit**
- **Roomelo:** append-only audit log enforced by a database trigger, a required reason on every action, a diff view, CSV export, filters kept in the URL. The cell Events tab merges system events with operator actions on one timeline.
- **Calibra before:** a per-shop lifecycle and impersonation history; `platform_audit_log` exists but has no fleet-wide view.
- **Gap:** no fleet audit page, and no merged system + operator timeline.
- **Do better:** later, a fleet audit page that merges `platform_audit_log`, lifecycle events and the incident transitions into one stream.

**Tenant detail page**
- **Roomelo:** header with an "open admin" split button, disabled-with-reason actions, reason dialogs, an infra tab per tenant, adaptive 1.5s polling while a job runs.
- **Calibra before:** header with status and health pill, impersonate button, actions menu, keyboard tabs; overview, billing, health, domains, lifecycle and access tabs.
- **Gap:** no per-shop infra view.
- **Do better:** a **Usage** tab (traffic with bands, growth charts, share of the platform) and a usage chip in the header, colour-graded and opening the tab.

**Billing / revenue**
- **Roomelo:** manual receipts queue, monthly bars; no MRR or churn.
- **Calibra before:** MRR / ARR, overdue, dunning, invoices, payments.
- **Gap:** Calibra is ahead.
- **Do better:** grade overdue amounts against the dunning bands (left).

**Search / command palette**
- **Roomelo:** ⌘K with pages and server-side tenant search; Tab drills into tenant actions. A **non-debounced** query fires on every keystroke.
- **Calibra before:** ⌘K with fuzzy pages, shops, per-shop actions and recents.
- **Gap:** at parity.
- **Do better:** added "Shops by resource usage" and a per-shop "Usage" command.

**Bulk actions**
- **Roomelo:** checkbox selection, then extend / plan / tag. Runs **serially inside one HTTP request** (up to 200 tenants), with tag edits that are not transactional.
- **Calibra before:** none.
- **Gap:** missing.
- **Do better:** later, as a queued job with a dry-run preview and a result per shop.

**Empty / loading / error states**
- **Roomelo:** skeletons, dashed empty plots, gaps for null samples, "not reporting" tiles. Collector errors show as raw codes.
- **Calibra before:** the same patterns, with a plain-words reason for each unavailable source.
- **Gap:** at parity.
- **Do better:** usage charts explain *why* they are empty (hourly snapshot vs no traffic); lists keep the previous range's rows while loading.

**Density & polish**
- **Roomelo:** hand-written SVG charts, a virtualised data grid, tokens. The share palette is hard-coded hex, and **tenant colours come from sorted index modulo 8**, so they shift whenever the tenant set changes.
- **Calibra before:** Recharts with validated `--viz-*` tokens. But slot 4 was amber, the same family as the warning colour.
- **Gap:** amber collision.
- **Do better:**
  - Make slot 4 violet (re-validated in light and dark), so a series can never look like a warning.
  - Give share bars stable per-shop colours (slot by shop id).
  - Round axis tops to nice numbers and keep count axes on whole numbers.

**Keyboard UX**
- **Roomelo:** ⌘K, `?`, `/` to focus search, `g`+letter navigation.
- **Calibra before:** ⌘K, `g` chords, j/k row navigation, number keys for shop tabs.
- **Gap:** at parity.
- **Do better:** the new shop tab joins the 1–7 number keys.

**Real-time updates**
- **Roomelo:** polling every 10–60s. The alert feed polls even in background tabs, and some data has no server cache.
- **Calibra before:** 10s / 60s polling, paused when the tab is hidden or by the operator, exponential back-off, server memo shared across viewers.
- **Gap:** at parity.
- **Do better:** the new endpoints follow the same rules (memo 15–60s, 60s polling, paused when hidden).

## Things Roomelo does badly that we avoid

- **Colour from the latest value only.** A spike an hour ago reads as fine, and one current blip turns the whole history red.
- **Thresholds split across code paths.** There are hard-coded thresholds next to the configurable ones (`rss / limit > 0.9`, "warning = 85% of the threshold"). Calibra had one too: the Storage tab re-declared the backup 26h/50h bands. It now reads the level from the API.
- **In-memory alert state** that resets on restart.
- **Unbounded per-tenant work on a poll:**
  - the live summary asks every chat process for stats, 8 at a time;
  - the uploads folder walk runs uncached every 30s.
- **Serial bulk actions inside one request.**
- **Non-debounced palette search.**
- **Category colours by rank** (index modulo 8), so a tenant's colour changes when another tenant appears.

## Built in this round

- **Severity-aware charts:**
  - a shared treatment in `InfraChart` and `Sparkline`, with the logic in `components/charts/severity.ts` and its unit tests;
  - all bands come from `app/services/infrastructure/thresholds.ts`;
  - applied to CPU, memory, disk (one small chart per mount), DB connections, queue depth (one small chart per queue), p95, the 5xx rate, a shop's 5xx rate and latency, and the health-score history (lower is worse).
- **Per-shop attribution:**
  - `tenant_usage_samples`, filled by additive per-replica traffic windows and the hourly usage snapshot;
  - Infrastructure → Shops (share bars, a sortable table with sparklines and graded cells, a "how this is measured" section);
  - shop detail → Usage, plus the header chip.
- **Incident timeline** from health-check transitions, with new `queue_depth` and `latency` checks.
- **Palette commands, stable colours, nice axes**, and violet replacing amber in the categorical palette.
- **Dev-only `INFRA_THRESHOLDS_OVERRIDE`** to force warning and critical states.

## Left for later

- Configurable thresholds and alert rules, with acknowledge, silence and notifications (email / SMS / Bale).
- A fleet audit page that merges operator actions, lifecycle events and incidents.
- Bulk actions as queued jobs with a dry-run preview.
- Saved views and a density toggle for the shops tables.
- Grading billing overdue against the dunning bands.
- Per-shop queue attribution from `queue_jobs` payloads.
- Logos for Postgres, Redis, Docker and MinIO in the `ProviderLogo` registry (none are there yet).

# Raayti Support: product and technical spec (v1)

Scope: shop members (owner, admin, staff) send tickets from `apps/admin` to Raayti's team. Raayti operators work them in `apps/platform` (the console). The backend is `apps/api`. Spot-checked in the repo: `apps/api/app/services/{tenant_numbering_service,tenant_context,tenant_runner}.ts` exist. There is no Jalali or holiday business-calendar code, so the calendar is new and hand-written with `Intl` (`fa-IR-u-ca-persian`), not a new dependency. The console views today are `leads.tsx`, `shop-detail.tsx`, `overview.tsx` and others.

---

## 1. Principles

1. **Describe first, classify later.** The user says what kind of message it is (problem, question, feedback) and writes it. We guess the topic, and they change it with one tap; priority is ours. A topic list is a fallback, never a gate. This is the opposite of portal.ir's topic-first form.
2. **The ticket already knows the shop.** Shop, plan, role, page, linked record, browser, app build and recent failed request IDs are attached automatically. The user sees this as a removable "attached info" list. Operators see the whole shop next to the thread, which is our biggest advantage: we own the data.
3. **Status always says whose turn it is.** Internally there are richer statuses. The shop sees five plain labels, each paired with an action or a time: «منتظر پاسخ پشتیبانی» and «منتظر پاسخ شما», never the ambiguous «در انتظار پاسخ».
4. **Only promise what we keep.** The reply time is a live clock on a Tehran business-hours calendar (configurable Thursday, editable Iranian holiday table). It pauses while we wait on the shop. Below a minimum sample it shows a vague phrase instead of a number. One published set of hours, in one place.
5. **Reach people where they are, and only at moments that matter.** In-app plus SMS plus email. Notifications fire on a staff reply, on «منتظر پاسخ شما», and on solved. Internal churn never notifies anyone.
6. **One thread per problem, and a person is always one click away.** Replying reopens a solved ticket. A closed ticket becomes a linked follow-up. Duplicate and incident guards stop floods. Deflection never blocks sending.
7. **Native to Raayti's conventions.**
   - Base UI and panel-kit, Calm Neutral palette, one primary action per view.
   - URL sheets; settle-then-persist on selects and toggles; same-value PATCH is a no-op.
   - Tenant RLS tables, fa first, MCP-classified routes.
   - Private object storage. No new dependencies.

---

## 2. Requester experience (`apps/admin`)

### Entry points (all open the same «تیکت جدید» page, `/support/new`, with the topic, record, failed request and origin page in its query; owner, 2026-12-21: writing a ticket deserves its own page)

- **Sidebar.** A `NAV_FOOTER` link «پشتیبانی» above Settings, with a LifeBuoy icon from `#/icons`. Its count chip, `NavCountKey` `supportAwaiting`, counts tickets in «منتظر پاسخ شما». It has no capability gate. Wiring: `apps/admin/src/components/nav/nav-config.ts` and `use-nav-counts.ts`.
- **Top bar.** A ghost help button between ThemeToggle and NotificationBell (`apps/admin/src/components/Topbar.tsx`). It opens a popover with:
  - "New ticket"
  - "My tickets (n waiting on you)"
  - the active incident, if any
  - support hours, and whether we are open now
- **Command palette.** «تیکت جدید», «تیکت‌های من» and «گزارش مشکل در این صفحه» in `components/command/commands.tsx`.
- **Contextual "Report a problem with this…" links**, which prefill the record and the topic:
  - in the overflow menu of order, product, customer, return and page record headers (`components/record/record-header`)
  - in PSP/payment setup failures, domain/DNS/TLS verification, import/export failures and the subscription/billing page
- **Error toasts.** `runWithToast` errors with a 5xx status or an unknown code get a «گزارش به پشتیبانی» action that carries the request ID (`apps/admin/src/lib/mutation-toast.ts`).
- **Account level.** An «تیکت‌ها» item in `AccountMenu.tsx`.

### Start flow: one page, one screen, no wizard

1. **Incident banner** (when a platform incident is active). One line: the title and status, «جزئیات» to read the last update, «خبرم کنید» to subscribe (no ticket), and a dismiss («مشکل من چیز دیگری است») that continues to the form.
2. **Intent first, in one quiet control** (owner, 2026-12-21: people also send feedback, not only issues). A segmented choice at the top of the card: «مشکل دارم» / «سؤال» / «پیشنهاد یا بازخورد». It only changes the words and the topic: the editor's heading and example adapt, and the bug-report template chip shows for a problem only. It never sets a priority.
3. **One editor**, the support preset of the admin rich-text core (light markdown, AI-app paste kept formatted). Attachments, paste and drop live in its toolbar; the "paste or drop an image" hint is the attach button's tooltip, not a sentence on the page.
4. **Topic, one line, inferred live.** «موضوع: پرداخت و درگاه · تغییر». Inference runs on the debounced text plus the route (on `/orders/*` it preselects «سفارش و ارسال») and matches fa-normalized keywords from `support_categories.keywords` with the `@raayti/links` folding. «تغییر» opens the full chip set; with nothing to go on the line reads «خودمان تشخیص می‌دهیم · انتخاب» (the chips are not spread open, so the card never jumps while the member types, and the API guesses again on send). Feedback has no topic row: it files as «درخواست قابلیت» when the text reads like one, else «نظر و بازخورد».
   - Topics are written by us, not copied from the competitor:
     - «پرداخت و درگاه»
     - «دامنه و SSL»
     - «سفارش و ارسال»
     - «محصولات و انبار»
     - «ظاهر و قالب فروشگاه»
     - «اشتراک و صورت‌حساب»
     - «حساب و دسترسی اعضا»
     - «درخواست قابلیت»
     - «سایر»
     - «نظر و بازخورد» (starter set 2, appended after the operator's order on an existing database)
   - Topics are drag-ordered in the console.
5. **No priority picker; priority is Raayti's call** (owner, 2026-12-21: shown reply times per option, everyone picks the fastest and urgent stops meaning anything). The API sets priority from the topic's default (inferred or picked). The member's only lever is one honest emergency path, for the problem intent only: a checkbox phrased as a fact, «فروشگاه کلاً از کار افتاده و مشتری‌ها نمی‌توانند خرید کنند», with no times. On, it says «این گزینه تیم کشیک را فوراً خبر می‌کند؛ فقط برای قطعی کامل» and, when an incident is running, offers following it instead. It sends `impact: "shop_down"` (urgent); the create endpoint refuses any other impact (422), logs each emergency with the shop's count over 30 days, and the console lists them under «اضطراری از طرف فروشگاه». Operators change priority in the console.
6. **«اطلاعات همراه», one collapsed row** with a one-line summary («سفارش ۱۰۴۲ · ۴ مورد از صفحه»). Inside:
   - the topic's own questions, at most 3 (payment: gateway with the logo registry and transaction/order; domain: which domain; feature request: "how would this help your sales?");
   - linked records: a picker over the shop's orders, products, customers, returns and pages, rendered as rich chips, prefilled from the entry point, stored as refs, not copies;
   - the page context: page, role, plan, browser and screen, app build, the last 5 failed requests with their codes; each chip can be removed, which gives full transparency.
7. **Attachments.**
   - Ways to add: drag and drop, paste a screenshot, mobile camera.
   - Limits: up to 5 files of 20 MB each. Allowed types are images, PDF, txt/log/csv/json and HAR.
   - Shown as thumbnails with progress in the editor's footer.
   - HAR files and logs get a privacy note.
8. **«تنظیمات بیشتر», one collapsed row** whose summary is the state («اشتراک با اعضا روشن · دسترسی موقت خاموش»): sharing with the shop's members, and «اجازه دسترسی موقت پشتیبانی به پنل» (off by default; when on, the console's impersonation becomes time-boxed to this ticket, 72h, audited and revocable from the ticket).
9. **Aside: one reply promise for the whole ticket**, from the priority the API will give it: «پاسخ ما تا یکشنبه ساعت ۱۱:۰۰» (off-hours: «چهارشنبه ساعت ۹:۰۰ برمی‌گردیم»; emergency: «تیم کشیک فوراً خبردار می‌شود»), the usual time («معمولاً در ۴ ساعت کاری»), open or closed now, and the full hours behind «ساعت پاسخ‌گویی». It updates when the topic or the emergency switch changes.
10. **«شاید کمک کند», only once there is something** (no permanent empty state; the fastest answer is the one that needs no ticket). In the aside on a wide screen, under the card below it:
    - matching help snippets
    - known issues
    - the duplicate guard: «تیکت #۱۰۴۲ دربارهٔ همین سفارش باز است. به آن اضافه شود؟» with [افزودن به آن] [نه، تیکت جدید]
    - each snippet asks «مشکلم حل شد» / «نه، ادامه». A yes records the deflection and returns to the page the member came from.
11. **Header.** The single primary «ارسال» (Ctrl/Cmd+Enter submits) and «انصراف»; no subtitle.
    - The draft (text, intent, picked topic, emergency switch) autosaves per shop via `shopStorageKey`.
    - The leave guard protects unsent text.
12. **Success state in place on the page.** The ticket number, the reply-time promise, three "what happens next" lines (including the SMS when we reply), [مشاهدهٔ تیکت] and a 5s «لغو ارسال» (undo; the server delays notifying operators by 5s via a job `.in()`).
13. **No title field.** The API derives the subject from the first sentence (≤80 chars). A title written by an LLM from the whole ticket is planned (v1.5, with the AI triage in §6); the page never asks for one.

### «پشتیبانی» list (`/support`, the `routes.support.list` FillPage grid)

- **CountTabs:** «باز» (all not solved), «منتظر پاسخ شما», «حل‌شده», «همه».
- **Search** over subject and messages, plus topic, creator and linked-record facets. This beats Intercom, whose ticket list has no filters.
- **Each row shows:**
  - number
  - subject
  - status pill (icon plus text, from `views/support/status-tone.ts`)
  - topic
  - last activity as relative Jalali time
  - unread dot
  - assignee avatar and first name («مریم از تیم رایتی»)
  - creator (when viewing the whole shop)
- The empty state uses a new `support` illustration (add it to `EMPTY_ILLUSTRATION_NAMES` plus the drawing).
- On mobile, rows render as cards.

### Thread (`/support/:id`, `RecordPage` split archetype A)

**Main column.** A chat-like timeline: messages plus system events such as «اولویت به فوری تغییر کرد», «به اختلال X پیوند خورد» and «ادغام شد با #…».
- Operator messages show the real name and avatar.
- Attachments open in `components/media-viewer`.
- Linked-record chips deep-link to the record.
- Internal notes never reach this API.
- The composer is sticky on mobile: a Textarea with a light-markdown hint and attachments (no rich-text editor; see §5).
- Below an operator reply it shows «دیده شد ✓» receipts.

**Aside:**
- Status with its one-line meaning; reply-by time or «در صف · نوبت شما نیست».
- Topic, impact, linked records, attached info, participants (CC), the share switch, temporary access with time remaining.
- Actions: «مشکلم حل شد» (solve) and «گزارش برای پیگیری بیشتر / درخواست سرپرست» (escalate). Escalate sets `escalated_at`, bumps priority by one and flags the ticket for a lead.

**Live updates.** Transmit channel `support-tickets/:tenantId/:ticketId` (nudge → refetch). The console shows «کارشناس در حال نوشتن…» from the operator's typing heartbeat.

### Visibility and sharing

- Owner and admin see every ticket in the shop: capability `support.view_all`, min admin.
- Staff see their own, tickets they are CC'd on, and tickets marked shared.
- New tickets default to «اشتراک با اعضای فروشگاه» = on, and the creator can turn it off.
- CC lists shop members only.

### Notifications for the requester

| Moment | In-app (bell) | SMS | Email |
|---|---|---|---|
| Operator public reply | yes | if still unread after 10 min (urgent: immediately) | yes |
| Status → «منتظر پاسخ شما» | yes | yes | yes |
| Reminder after 3 business days waiting | yes | yes | yes |
| Solved (with CSAT links) | yes | yes (short link) | yes |
| Incident update / fixed | yes | yes (once) | yes |
| Feature request shipped | yes | no | yes |

- Every message deep-links through the existing staff OTP sign-in.
- Preferences live on the profile page as per-channel switches, settle-then-persist.

### CSAT, reopen and follow-up

- On solve, the thread, the email and the SMS show three faces, «عالی / معمولی / ناراضی», plus an optional comment.
- The rating can be changed for 10 days and is credited to the solving operator.
- «ناراضی» alerts the team lead and asks «می‌خواهید تیکت دوباره باز شود؟».
- A reply on a solved ticket reopens it to the same assignee.
- After closing (5 days after solved), the composer becomes «پیگیری جدید» and creates a linked follow-up with the context copied over.

---

## 3. Operator experience (`apps/platform`)

### Inbox (`/support`, `<Page fill>`, `TabStrip` + `TabCount`, `ListFrame` + `SettledTableBody`, from `views/leads.tsx`)

- **System views**, each with a live count: Mine, Unassigned, All open, Breaching soon / breached, Urgent, Waiting on shop, On hold, Snoozed, Mentions, Recently solved.
- **Saved views**, personal or shared: filters on topic, priority, plan tier, shop, tag, team, assignee, SLA state and channel.
- **Default sort:** SLA due ascending, then priority. Never creation time.
- **Row:**
  - SLA chip (remaining or overdue; the colour tone is paired with text)
  - priority glyph, number, subject, shop name and plan badge, topic
  - requester and role, assignee, last activity
  - a viewer dot (yellow viewing, red typing)
- **Bulk actions** (multi-select): assign, status, tag, apply macro.
- **Polling:** `refetchInterval` of 15s on the active view and 60s on counts. The console has no SSE today, and v1 does not add it.
- **Overview.** `GET /platform/overview/attention` gains "breached/urgent tickets".
- **Shop detail.** `views/shop-detail.tsx` gains a «تیکت‌ها» tab.

### Ticket (`/support/:id`), three columns

**Left: timeline.** Messages, internal notes (amber surface, «یادداشت داخلی» label) and events, interleaved.

**Center bottom: composer.**
- Reply/Note toggle: R and N, with a distinct background when in Note mode.
- `@mention` operators in notes.
- `/` opens macros; ⌘K opens the palette.
- Attachments; send button with a status split: «ارسال و منتظر پاسخ شما», «ارسال و حل‌شده», «ارسال و در حال بررسی».

**Right: shop context sidebar** (a server-built `ticket_context` over `postgres_admin`):
- Shop: plan and expiry, trial, status, created date, health score.
- Domains with TLS/DNS state; PSP gateways with health.
- Last 7 days of orders and GMV; storefront URL.
- Requester role and other members.
- Previous tickets with CSAT.
- Recent shop audit events (`admin_audit_log`) and recent errors (GlitchTip link).
- The captured context and linked records, each resolving to a console or admin deep link.
- Quick actions: «ورود به پنل فروشگاه» (enabled only while temporary access is granted, otherwise shows the reason); extend trial (owner role).

**Header fields.** Status, priority, topic, team, assignee, tags, snooze-until. Each is a `ConsoleSelect` with `useSettleMutation`. A same-value PATCH writes nothing.

### Collision handling

- Presence uses a heartbeat: `POST …/:id/presence` every 15s carrying `{viewing|typing}`, stored in Redis with a 45s TTL. It is returned on the detail poll (5s while open) and in list rows.
- **Send-time guard.** The reply POST carries `last_seen_message_id`. If a newer public message exists, the API returns 409 `E_TICKET_STALE` and the UI shows «مریم ۲۰ ثانیه پیش پاسخ داد. قبل از ارسال ببینید». The draft is kept, with Send anyway / Discard.
- Field PATCHes carry `version`. A mismatch returns 409 and the field is refetched.

### Saved replies (macros)

- Shared or personal, grouped by topic, searchable, with usage counts.
- Variables with fallbacks: `{{member.first_name|همکار گرامی}}`, `{{shop.name}}`, `{{shop.domain}}`, `{{shop.plan}}`, `{{ticket.number}}`, `{{agent.first_name}}`.
- v1 actions: set status, priority, tags and team.
- Editing is one language at a time: fa is the main language and en is hidden.

### Assignment

- Teams: Billing, Technical, Domains & DNS, Storefront/Design, Onboarding, General.
- Routing is by topic → team.
- «به من» and «بعدی» assign: "take next" picks the most urgent unassigned ticket in my teams.
- Reopened tickets go back to the last assignee.
- An operator's «غایب» flag returns their open tickets to the team queue.

### Incidents

- Create from the console: title, body, status `investigating|identified|monitoring|resolved`, affected topics.
- An incident shows the admin banner and appears in the start-flow banner.
- Tickets can be linked one by one or in bulk.
- Posting an update broadcasts one templated public message to every linked ticket and SMSes once.
- Resolving moves linked tickets to solved, with CSAT suppressed.
- Feature-request tickets link to a «درخواست قابلیت» tracker. Its +1 count is shown, and a "shipped" broadcast goes to everyone linked.

### Merge

- Same-shop duplicates only. The source is closed with `merged_into_id`, its messages are shown inline in the target, and the shop is notified.
- The source's SLA freezes.

### Keyboard shortcuts

j/k, Enter, r, n, a (assign), e (solve), s (snooze), l (tags), p (priority), ⌘Enter, ? (help), G S (go to Support). Shortcuts match on `event.code` so the Persian layout works. Defined in `src/lib/keyboard.ts` and `KeyboardShortcuts.tsx`.

### Reporting (`/support/reports`)

- KPI strip: open backlog, breached now, median FRT today, CSAT for 30 days.
- Report page:
  - created / solved / backlog over time
  - first response and resolution time, as p50 and p90, in business hours and in calendar hours
  - SLA attainment %, replies to resolve, reopen rate
  - CSAT score (%عالی − %ناراضی) and deflection rate
  - breakdowns by topic, team, operator and plan tier
  - a busiest-hours heatmap (Sat-start week)
- Medians only, no means.

### Search

- `#1234` jumps straight to the ticket.
- Full text runs on a fa-normalized `search_text` column (ی/ي, ک/ك, ZWNJ, digits; reuses the `@raayti/links` folding) with a `pg_trgm` GIN index, if the extension is present. Otherwise use ILIKE on the normalized column.
- Meilisearch is v2.

---

## 4. Data model, state machine, SLA engine and jobs

### Tenant tables

These follow the template `1750048400000_create_shop_post_comments.ts`: `tenant_id` from the GUC, FORCE RLS, composite `(tenant_id,id)` keys and composite foreign keys. Operators reach them via `postgres_admin` with an explicit `tenant_id` filter.

**`support_tickets`**

| Group | Columns and constraints |
|---|---|
| Identity | `id`, `tenant_id`, `number` (a GLOBAL bigint from sequence `support_ticket_number_seq`, unique; so `#1234` is unambiguous in the console) |
| Requester | `requester_user_id`, `requester_account_id` (no FKs; names via `ActorDirectory`) |
| Content | `subject`, `category_key`, `fields jsonb` (only answered fields), `linked_refs jsonb` (`[{kind,id}]`), `context jsonb` (sanitized, user-trimmed) |
| Classification | `priority` CHECK `low,normal,high,urgent`; `impact` (only `shop_down` from a member now: the emergency flag; the other values remain for console/demo data); `status` CHECK `new,open,on_hold,awaiting_customer,solved,closed` |
| Routing | `snoozed_until`, `team_key`, `assignee_platform_user_id`, `tags text[]` |
| Origin | `channel` CHECK `dashboard,mcp,console,email` |
| Sharing and access | `shared_with_shop bool`, `access_granted_until`, `escalated_at` |
| SLA | `first_response_due_at`, `next_response_due_at`, `resolution_due_at`, `first_responded_at`, `sla_paused_since`, `sla_paused_minutes`, `sla_first_breached_at`, `sla_resolution_breached_at`, `sla_warned_at`, `sla_policy_id` |
| Timestamps | `last_message_at`, `last_customer_message_at`, `last_operator_message_at`, `solved_at`, `closed_at`, `reopened_count` |
| Links | `merged_into_id`, `followup_of_id`, `incident_id` |
| CSAT | `csat_score smallint`, `csat_comment`, `csat_at`, `csat_operator_id` |
| Other | `spam bool`, `search_text`, `version int`, timestamps |

Indexes: `(tenant_id,status,last_message_at)`, `(status,first_response_due_at)`, `(status,resolution_due_at)`, `(assignee_platform_user_id,status)`, trigram on `search_text`.

**Other tenant tables**

- `support_ticket_messages`: `ticket_id`, `author_kind member|operator|system`, `author_user_id`, `author_platform_user_id`, `visibility public|internal` (CHECK: internal requires an operator author), `body` (light markdown source), `body_text`, `source`, `mentions int[]`, `via_macro_id`, `created_at`.
- `support_ticket_attachments`:
  - columns: `ticket_id`, `message_id` (null while pending), `disk_key`, `filename`, `mime` (sniffed), `size`, `sha256`, `width`, `height`, `uploaded_by_kind/id`, `created_at`
  - pending uploads expire after 24h
- `support_ticket_events`: append-only; `kind`, `from`, `to`, `actor_kind/id`, `payload`, `created_at`.
- `support_ticket_participants`: `ticket_id`, `user_id`, `role requester|cc`, `last_read_message_id`, `notify_muted`. This drives unread state and receipts on the shop side.
- `support_deflections`: `user_id`, `snippet_id`, `incident_id`, `query_text`, `created_at`. Feeds metrics.

### Global tables (no RLS, `postgres_admin` only, like `platform_leads`)

- `support_categories`: `key`, `name jsonb`, `icon`, `keywords text[]`, `fields jsonb` schema, `default_team`, `default_priority`, `position`, `active`.
- `support_teams` and `support_team_members`.
- `support_sla_policies`: `plan_tier`, `priority`, `first_response_min`, `next_response_min`, `resolution_min`, `clock business|calendar`.
- `support_business_calendar`: one row: weekly hours jsonb (Sat–Wed 9–18, Thu 9–13 configurable, Fri off), tz `Asia/Tehran`.
- `support_holidays`: `date`, `title`, `kind fixed|lunar`, `half_day`. Seeded yearly with the fixed Solar Hijri holidays plus an imported lunar list; operators edit the moon-sighting shifts.
- `support_macros`.
- `support_saved_views`.
- `support_help_snippets`: short curated answers per category with keywords. These are the deflection content until a help centre exists.
- `support_incidents` and `support_incident_updates`; `support_incident_subscriptions` (tenant, user).
- `operator_presence` lives in Redis, not Postgres.
- `platform_operator_availability`: `platform_user_id`, `away`.

### Customer-facing status map

| Internal | Shop label |
|---|---|
| `new`, `open` | «منتظر پاسخ پشتیبانی» |
| `on_hold` | «در حال بررسی» (shows "with engineering" if the note says so) |
| `awaiting_customer` | «منتظر پاسخ شما» (highlighted, counted in nav) |
| `solved` | «حل شد» |
| `closed` | «بسته شد» |

Snooze shows the underlying status.

### Transitions (pure state machine in `apps/api/app/services/support/ticket_rules.ts`)

- `new` → `open`: on assignment or first internal action. It stays `new` until the first public operator reply, which sets `first_responded_at`.
- Operator public reply → the chosen status, default `awaiting_customer`.
- Member reply on `awaiting_customer`, `on_hold` or `solved` → `open`; from `solved` also `reopened_count++` and the ticket goes back to the last assignee.
- `closed` is terminal: a member reply is refused with `E_TICKET_CLOSED` and the UI offers a follow-up.
- `solved` → `closed`: system only, 5 calendar days after solve.
- `awaiting_customer` → `solved`: system, 7 business days after a reminder on day 3.
- Merge source → `closed` with `merged_into_id`.
- `spam` excludes the ticket from metrics and notifications.

### SLA engine (`services/support/sla_calendar.ts` pure, plus `sla_service.ts`)

- `addBusinessMinutes(start, minutes, calendar, holidays)` and `businessMinutesBetween(a, b, …)` walk Tehran-local day windows. Pure and exhaustively unit-tested: Thursday half day, Friday, Nowruz span, DST-free Tehran.
- **Policy resolution:** match on `plan_tier` × `priority`. Urgent defaults to the calendar clock (24/7), with on-call alerts.
- **On create:** set `first_response_due_at` and `resolution_due_at`.
- **On a member message while our turn is idle:** set `next_response_due_at`.
- **Entering `awaiting_customer`:** set `sla_paused_since`. Leaving it: add the elapsed business minutes to `sla_paused_minutes` and shift `resolution_due_at`.
- A priority or policy change recomputes the dues from the original timestamps, never backdating a breach.
- `solved` fulfils the targets; a reopen reactivates them.
- **Expected reply shown to shops:** a daily `SupportResponseStatsJob` computes the median business-minute FRT per priority over 14 days, stored in `support_stats` in Redis/a global table. If n<5, the shop sees the policy target phrased softly («معمولاً کمتر از ۴ ساعت کاری»).

### Jobs (`apps/api/start/schedules.ts`, `.timezone("Asia/Tehran")`, documented in the header table)

- `SupportSlaSweepJob`, every 2 min. Stamps breaches, warns at 75% (`sla_warned_at`), writes events, and alerts via `operator_notifier` (Bale/SMS) for urgent tickets and breaches.
- `SupportLifecycleJob`, hourly. Sends the awaiting-customer reminder on day 3, auto-solves on day 7 (CSAT asked), closes solved tickets after day 5, wakes snoozed tickets and expires `access_granted_until`.
- `SupportNotifyJob`, dispatched after commit. Fans out the in-app notification (`notifyAdmins` inside `withJobTenantContext`), mail and SMS. This is how console writes reach tenant context.
- `SupportResponseStatsJob`, daily at 03:00.
- `SupportAttachmentPruneJob`, daily. Removes orphaned pending uploads.

---

## 5. API, MCP, notifications and attachments

### Shop side (`apps/api/start/routes/admin_support.ts`, imported in `start/routes.ts`)

Gating:
- Base gate: `staffGate({ can: "support.use" })`, with `support.use` at min `staff`. Mirror it in `apps/admin/src/lib/shop/capabilities.ts` and `apps/mcp/src/auth/grant.ts`.
- `support.view_all` is min `admin`.
- Writes use `adminWriteLimiter` plus new `supportTicketCreateLimiter` (10 per member per day, 30 per shop per day; the 429 links to the open tickets) and `supportMessageLimiter`.
- Writes under impersonation return 403 `E_SUPPORT_IMPERSONATED`. An operator must not speak as the member.

Routes:

| Name | Method and path |
|---|---|
| `admin.support.index` | `GET /admin/support/tickets` (TableView: status, category, creator, q, linked) |
| `admin.support.counts` | `GET …/tickets/counts` |
| `admin.support.meta` | `GET /admin/support/meta` (categories, impact targets for this plan, hours/open-now, expected reply, active incidents) |
| `admin.support.suggest` | `GET /admin/support/suggest?q=&category=&ref=` (snippets, incidents, duplicate candidates) |
| `admin.support.deflect` | `POST /admin/support/deflections` |
| `admin.support.store` | `POST …/tickets` (`attachment_ids[]`, `context`, `linked_refs`, `undo_window`) |
| `admin.support.show` | `GET …/tickets/:id` (public messages and events only; transformer `forAdmin` strips internal notes, operator emails and tags) |
| `admin.support.reply` | `POST …/:id/messages` |
| `admin.support.upload` | `POST /admin/support/attachments` (pre-upload, multipart) |
| `admin.support.download` | `GET …/attachments/:attId` (streamed with auth) |
| `admin.support.solve` | `POST …/:id/solve` |
| `admin.support.followup` | `POST …/:id/followup` |
| `admin.support.escalate` | `POST …/:id/escalate` |
| `admin.support.csat` | `PUT …/:id/csat` |
| `admin.support.update` | `PATCH …/:id` (`shared_with_shop`, cc, access grant; same-value is a no-op) |
| `admin.support.read` | `POST …/:id/read` |
| `admin.support.cancel` | `DELETE …/:id/pending` (undo window) |
| `admin.support.incident_subscribe` | `POST /admin/support/incidents/:id/subscribe` |
| `admin.support.incident_unsubscribe` | `DELETE /admin/support/incidents/:id/subscribe` |

Rules:
- Every write calls `recordAudit`.
- OpenAPI goes in `docs/api/reference/openapi/admin/paths/support/*` and `components/schemas/AdminSupport*.yaml`, registered in `admin.v1.yaml`, then `pnpm --filter @raayti/sdk codegen`.
- Transmit: add the `support-tickets` root to `KNOWN_CHANNEL_ROOTS`. Authorize when the user is the requester, a participant, or has `support.view_all`.

### Console side (inside `platformAuth`, new `apps/api/start/routes/platform_support.ts`)

Ticket routes:
- `GET /platform/support/tickets` (TableView: view, status, priority, category, team, assignee, tenant_id, tier, tag, sla=breached|due_soon, q, `#n`; meta counts per view)
- `GET …/:id` (with notes, context, presence)
- `PATCH …/:id` (status, priority, category, team, assignee, tags, snooze, spam; requires `version`)
- `POST …/:id/messages` (`visibility`, `last_seen_message_id`, `then_status`)
- `POST …/:id/presence`
- `POST /platform/support/attachments` and `GET …/attachments/:attId`
- `POST …/:id/merge`, `POST …/bulk`
- `GET /platform/tenants/:id/support-tickets`

Configuration and reporting routes:
- `GET|POST|PATCH|DELETE /platform/support/{macros,views,categories,teams,sla-policies,calendar,holidays,snippets,incidents}`, plus `POST …/incidents/:id/updates`
- `GET /platform/support/reports?from&to&group`

Rules:
- Every write calls `PlatformAudit.record` and also `recordAudit` on the shop when it touches shop-visible state.
- Settings writes require `platform_users.role = owner`. This is the first operator-role check, so add a `platformRole("owner")` middleware.
- OpenAPI goes in `platform/paths/support/*`, registered in `platform.v1.yaml`.

### MCP classification proposal (`apps/api/app/authz/mcp_policy.ts`)

- `MCP_ROUTES_PLANNED`, for a v1.5 tool set `support_tickets_list`, `support_ticket_get`, `support_ticket_create`, `support_ticket_reply`:
  - routes: `index`, `counts`, `show`, `meta`, `store`, `reply`
  - with `channel: mcp`, the AI-authored body is marked «ثبت‌شده توسط دستیار هوش مصنوعی»
  - add the tools to `docs/mcp.md` §5
  - this is a real differentiator: a shop's AI assistant files fully detailed tickets
- `MCP_ROUTES_DASHBOARD_ONLY`, reason «پیوست، رضایت، دسترسی موقت و حضور ابزار انسانی داشبورد هستند»: `upload`, `download`, `csat`, `update` (access grant/share), `read`, `cancel`, `solve`, `escalate`, `followup`, `deflect`, `suggest`, `incident_subscribe`, `incident_unsubscribe`.
- Run `mcp_coverage.spec.ts` and `route_roles.spec.ts`. Regenerate the manifest only when the tools land.

### Notifications

- **In-app.** Extend the `AdminNotificationType` union in `admin_notifier.ts` with `support.replied`, `support.awaiting_you`, `support.solved`, `support.incident_update` and `entityKind support_ticket`. Messages go under `messages.notifications.support.*`. In the same commit, map the deep links in `views/notifications/columns.tsx` and `notifications-list.tsx`, add `NOTIFICATION_KINDS.support`, and update `notification-bell-links.test.ts`.
- **Mail.** `apps/api/app/mails/support_mails.ts` uses the `layout()` RTL shell. Each email has a unique Message-ID, the subject `[#1234] …`, a «مشاهدهٔ تیکت» button and CSAT face links (signed single-use tokens).
- **SMS.** `deliverStaffMessage` (`services/accounts/staff_delivery.ts`) sends short texts with a short deep link. Quiet hours apply except for urgent tickets.
- **Operators.** New-ticket and mention notifications appear in the console as a polled unread badge. Urgent tickets and breaches also go out via `operator_notifier` (Bale + `OPS_SMS_TO`) through the `notify…Later` pattern.

### Attachments

- Add a private S3 disk `support` in `config/drive.ts` with env `SUPPORT_S3_*` declared in `start/env.ts`. Spin adds a MinIO bucket `raayti-support` in its bucket init.
- Keys: `support/tenants/{tid}/tickets/{ticketId|pending}/{uuid}`.
- Pipeline:
  - images go through `processMedia` (WebP re-encode, EXIF strip, ≤2000px), keeping the original only for PNG screenshots ≤5 MB so the text stays crisp
  - SVG is refused
  - other files are magic-byte sniffed against the allowlist and stored with `Content-Disposition: attachment`
  - sha256 dedup per ticket
- Serving: streamed through authenticated controllers on both sides, never public. Presigned GET can come later, since Drive supports it on the private disk.
- Tests use `drive.fake("support")`.

### Body format

Plain text with light markdown (bold, bullet and numbered lists nested three levels deep by indenting a marker, `>` quotes, inline/code fences with a language, autolinks), rendered by a small pure renderer in `packages/shared` (logic only; each panel styles it). That gives one XSS surface, no HTML stored, and no rich-text editor in the console. A paragraph, quote line or list item that starts with U+200E (LRM) or U+200F (RLM) keeps that direction whatever its letters say; anything else takes its direction from its first strong letter, and code is always left to right. Both panels draw a body with the same `light-body` rules (each with its own tokens): per-block `dir`, list markers on the item's own side, code in a hairline frame tinted from the text colour (so it reads on every bubble and in dark mode) with its language and a copy button. The shop dashboard writes it with an editor (the rich-text core's support preset) that shares those rules, so the message looks as it did while it was written: grouped toolbar with undo / redo, a ⌘/Ctrl+K link popover (`http(s)` only), a `/` menu, Tab / Shift+Tab nesting and code indent, a per-paragraph direction control, and a paste that turns AI-app Markdown and rendered chat answers into this format; the stored value is still the text.

---

## 6. v1 vs v2, and build order

### v1: one strong build, already better than every Iranian competitor

- **Requester flow:**
  - describe-first page, keyword and route topic inference
  - the emergency flag instead of a priority picker, one reply promise, topic fields, linked records
  - attachments (paste, drag, camera), visible and removable context capture
  - duplicate guard, snippet and incident deflection, incident banner and subscribe
  - draft autosave, undo window, concrete reply-by time
- **Requester pages:**
  - list with tabs, search and facets; thread with events, receipts, live updates and operator typing
  - solve, escalate, reopen-on-reply, follow-up
  - CSAT with a changeable rating; shop-wide visibility with sharing and CC; temporary access consent
- **Requester alerts:** in-app, email and SMS with the rules above; nav count; top-bar popover; palette; contextual links (orders, products, payments/PSP, domains, billing, error toasts).
- **Console:**
  - views (system and saved), SLA sort, bulk assign/status/tag
  - three-column ticket with notes, mentions, the send-with-status split and the shop context sidebar
  - presence plus the 409 send guard plus field versioning
  - macros with variables and actions; teams, topic routing, take-next and away
  - merge, incidents with broadcast, feature-request tracker with +1
  - shortcuts, `#n` search plus trigram, reports page plus KPI strip, settings screens
- **Engine:** the full SLA engine with the editable calendar, Thursday and holidays; all jobs; Bale and SMS alerts for urgent tickets and breaches.
- **API:** MCP routes classified; tools in v1.5.

### v1.5 / v2

- MCP tools.
- AI: triage suggestion with confidence, thread summary, grounded fa draft replies and tone rewrite, AI-first deflection that turns into a prefilled ticket (the human path is always visible).
- Reply-by-email (signed Reply-To token, blocked on inbound mail, PTR and port 25).
- Screen capture with a redact/blur tool (`getDisplayMedia` and canvas, no dependency).
- Voice notes.
- Scheduled callback slots («درخواست تماس») and console SSE.
- Round-robin and load-capped balancing.
- Meilisearch.
- Plan-tier priority support marketing.
- Bale-bot notifications to members.
- Cross-shop «همهٔ تیکت‌های من» in `(account)`, which needs `isAllowedStaffPath` entries.

### Build order (serial writes in the main thread; parallel only for research and independent console/admin views once the SDK lands)

1. **Pure core.** `ticket_rules.ts` (state machine, limits, `E_TICKET_*`), `sla_calendar.ts` and unit tests. The light-markdown renderer plus tests in `packages/shared`.
2. **Database.** Migration with tenant and global tables, RLS, the global number sequence, seeds (categories, teams, calendar, the 1405–1406 holiday list, default SLA matrix, starter snippets and macros). Models and `schema.ts` regeneration.
3. **Attachments.** Private disk, spin bucket and env; `attachment_storage.ts`.
4. **Shop API.** Services (`ticket_service`, `sla_service`, `ticket_context`, `ticket_notifier`), capability `support.use`/`view_all` with mirrors, limiters, transformers, TableView, controllers, routes, OpenAPI, MCP policy, Transmit channel, admin notification types and mail.
5. **Tests for steps 1–4.** `tests/functional/support/{admin_tickets,rls,attachments}.spec.ts` (two tenants under `raayti_app`; internal notes never leak; 401, 403, happy path with `assertAgainstApiSpec`, one test per filter).
6. **Console API.** Routes, owner-role middleware, merge, bulk, incidents, presence, reports, and `platform/support_tickets.spec.ts`.
7. **Jobs and schedules.** Plus `sla_jobs.spec.ts`. Then SDK codegen.
8. **Admin UI.** Routes, nav, top-bar popover, palette, the `/support/new` page, list, thread, context capture (`lib/support/context.ts` with a ring buffer of recent `ProxyError`s in `lib/queries/query-errors.ts`), contextual links, notification mapping, empty-state illustration, fa messages (`Support` namespace), `loading.tsx` files.
9. **Console UI.** Inbox views, ticket page, sidebar, macros and settings screens (drag-ordered categories), incidents, reports, shop-detail tab, overview attention, shortcuts.
10. **QA.** fa-only on a spin with seeded demo tickets across plans, holidays and breaches. Verify on a separate dev server; never restart the owner's spin.

---

## 7. Owner decisions (2026-12-21)

1. **Visibility:** owners and admins see every ticket of the shop; staff see their own plus shared / CC'd ones; a new ticket is shared with the shop by default.
2. **SLA:** Sat–Wed 9–18, Thu 9–13, Fri and Iranian holidays off (Tehran time, editable calendar in the console); urgent is 24/7 with on-call alerts. First-response targets in business hours: urgent 1h, high 4h, normal 8h, low 16h on the base plan; higher plans twice as fast. All editable in the console.
3. **SMS:** when a reply stays unread for 10 minutes, always for «منتظر پاسخ شما» and solved, at once for urgent tickets; never on every message.
4. **MCP:** routes classified now (list / show / create / reply as planned tools); the tools ship in v1.5.
5. **Attachments:** a new private bucket (`SUPPORT_S3_*`; MinIO in spin, a new private Arvan bucket on staging and production), streamed through the API only.
6. **AI:** none in v1 (keyword + route inference and curated snippets); triage, summaries and drafts in v1.5.
7. **Scope:** the full v1 in §6.
8. **Priority is ours, not the member's** (2026-12-21): no impact or priority picker on the start page, no per-option reply times. The API derives priority from the topic; a member may only flag «فروشگاه کلاً از کار افتاده» (urgent), which is logged and filterable in the console. One reply promise for the whole ticket.
9. **Start page IA** (2026-12-21): intent first (problem / question / feedback), no title field (an LLM-made title is planned), the rest behind «اطلاعات همراه» and «تنظیمات بیشتر».

## 8. Implementation notes (v1 fix pass)

These record how v1 reads the spec where it left room; §7 still wins.

- **«منتظر پاسخ شما» SMS.** Texted at once only when a reply moves the ticket into waiting on the shop (or solves it). A further reply while it already waits is an ordinary reply under the 10-minute unread rule, so a member is never texted for every message. Such a reply also restarts the day-3 / day-7 clock.
- **Notification switches.** Preferences are per shop, but the account profile has no shop context, so the in-app / email / SMS switches and the per-ticket mute live in the thread's «اعلان‌ها» card. They apply to every ticket in that shop.
- **Signing in as the requester.** The console's support sidebar uses the consent-gated ticket route only. The tenant page's general "log in as" stays a separate, audited operator power.
- **Response-time stats** are measured per ticket on its policy's clock (calendar for urgent), but are still grouped by priority only, not by plan.

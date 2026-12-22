# AGENTS.md: apps/mcp

`@raayti/mcp` is the Raayti MCP server: a stateless Node service at `https://mcp.<domain>/mcp` that lets one team member's AI app work in one shop. The binding design is [`docs/mcp.md`](../../docs/mcp.md). Read §2.2 (this service), §5.1 (the tool contract) and §6 (conventions) before adding or changing a tool. Repo-wide rules in the root `AGENTS.md` still apply.

## Shape

- `src/server.ts` is the entry. It creates a `node:http` server around one web-standard `fetch` (`src/http/router.ts`) through `toNodeHandler`, and shuts down gracefully on SIGTERM.
- The router creates **one** `createMcpHandler` at boot. Its options are `legacy: "stateless"`, a 2 MB body cap and a factory that builds a fresh `McpServer` per request from the request's grant. Per request it never builds a new handler.
- **Order of checks on `POST /mcp`:**
  1. Host allowlist: a wrong Host gets **421**. This is built by hand, because the SDK's helper answers 403.
  2. Origin allowlist: a disallowed browser origin gets 403.
  3. `requireBearerAuth`, whose verifier calls the API's introspection.
  4. Our `AuthInfo` goes into the handler.
- **Answers to other requests:**
  - `GET` and `DELETE /mcp` get 405 with `Allow: POST`.
  - PRM is served at `/.well-known/oauth-protected-resource[/mcp]`.
  - `/health/live` and `/health/ready` are open to all; `/metrics` is internal only.
- **Re-auth challenges.** When a tool call hits a 401, or a read-only refusal on a read grant, the router answers the HTTP request with a bearer challenge (401 or 403 `insufficient_scope`) instead of the JSON-RPC body.
  - It holds an SSE answer until the first `data:` event, so the challenge works in both eras.
  - A tool that streamed progress first keeps its in-band tool error.
- **No state is kept.** There is no database and no session, and introspection runs on every request with no cache. The per-grant call and concurrency limits in `src/mcp/limits.ts` are in-process. The API's limiters are authoritative.

## Rules

- **All API access goes through `src/lib/api.ts`.** It is the only `createAdminClient` call site. `.oxlintrc.json` enforces `raayti/no-direct-sdk-imports` at `error` for `apps/mcp/src/**`.
  - Tools never call `fetch`. They call `ctx.api.request({ route, method, path, … })`.
  - `route` is the API route name. It must be a key of `MCP_ROUTE_POLICY` in `apps/api/app/authz/mcp_policy.ts`; `src/tools/registry.test.ts` fails otherwise.
- **Every grant header is set in one place,** `src/api/call.ts`: the assertion bearer, tenant, tool, request, `Idempotency-Key` and `traceparent`. API failures map to the stable codes of §6.6 in `src/api/errors.ts` and nowhere else.
- **Conventions live in `src/conventions/`.** Use them; never hand-roll them in a tool.
  - Money in is `{ amount, unit }` with an explicit unit; money out is `{ rial, toman, display }`.
  - Dates out are `{ iso, jalali, display }`. Dates in are ISO or Jalali. Presets resolve in the shop zone with Jalali months and Saturday weeks.
  - Cursors are opaque and bound to their filters.
  - Each answer has a budget of about 24 KB, cut by `fitItems` with a `hint`.
  - Text blocks are capped at 1,500 characters. `ok()` caps them.
  - Shopper text is wrapped as `{ untrusted: { source, text } }`. Address free-text lines (street, unit, plaque, city, company, label) are always wrapped with `untrustedLine`, since an address is the point of the read.
  - A write tool that is not idempotent (`idempotentHint: false`) takes `request_id`, so a retry replays the first answer; `registry.test.ts` enforces it.
- **Conventions fall back when the shop context is missing.** `conventionsOf(ctx)` reads `GET /admin/mcp/context`. If that call fails for a reason unrelated to the grant (it is a 501 stub until WP-1's follow-up lands), tools use Toman, Asia/Tehran and this process's clock.
- **Tools:**
  - One file per tool under `src/tools/<toolset>/`, listed in that set's `index.ts` in a fixed order. `ToolDefinition` in `src/tools/types.ts` is the contract.
  - Inputs are `.strict()` zod objects. The output schema is the `outputSchema`.
  - Descriptions are constant English, with Persian keywords up front. They never interpolate shop data.
  - Visibility is a pure function of the grant (`toolsFor`). Write tools are hidden on read connections. The API re-checks everything.
  - Order and customer handles resolve through `src/tools/orders/shared.ts` (`findOrder` reads the masked order list, so a write can check the status without spending the customer-row budget; `ORDER_EDGES` mirrors the API's transition table and a test reads it) and `src/tools/customers/shared.ts` (`resolveCustomerId`: a phone matches the stored E.164 number by its national digits). Contact details appear only in single-record reads and in customer lists, which the API counts; order and return lists show names only.
  - Plans go through `src/tools/plans.ts`: `createPlan` for `*_preview` tools, and `writeOrPlan` for a tier-1 write, which turns an approvable `BUDGET_EXCEEDED` (`payload.approvable`) into an `over_budget` plan. A tool making several writes in one call gives each its own `operationIndex`, so their idempotency keys differ.
  - `plan_apply` runs the engine in `src/plans/apply.ts`. The service keeps no plan state: the grant's own plan reads (`GET /mcp/plans/:id`, `POST …/claim`) carry each operation's stored `method`, `path`, `body` and `consumed`, and the engine replays every unconsumed one exactly as stored with `plan: { publicId, op: idx }` and `operationIndex: idx`. (The engine would send a `?query` in a stored path as the query, but the API refuses plan operation paths with a query string or fragment, reason `query_string`.) One call applies for at most `APPLY_SLICE_MS` (40 s, inside the 60 s assertion) and sends progress at the start, then at most every `PROGRESS_INTERVAL_MS` (60 s, under Caddy's 5-minute idle cut); when the slice runs out the plan stays `applying` and the next `plan_apply` call resumes it. A retryable refusal (rate limit, lock, 5xx) pauses the same way instead of failing the operation; `E_MCP_PLAN_OP_USED` (another call on the same plan got there first) counts as done; `E_MCP_PLAN_STATE` (another call settled the plan) reads the plan instead of completing it. The engine branches on `ToolError.apiCode`, the API's own code, which never reaches the model. A new write route a plan kind may hold must be added to `PLAN_ROUTES` in `src/tools/core/plan_apply.ts`.
  - Drafts (`draft_get`, `draft_update`) go through `/mcp/drafts/*` only. No tool publishes a page, a blog post, a design or a review reply; those answers point at the dashboard.
- **The v1 catalog (54 tools, `docs/mcp.md` §5).** Each set's `index.ts` lists its tools in the §5 table order, and `src/tools/registry.test.ts` holds the full ordered list plus a count test, so adding a tool means adding it there too. A staff read connection sees every toolset and 27 tools. `media_import_url` is the only `openWorldHint: true` tool and is visible only when `grant.policy.media_import` is true.
  - `core/`: `shop_overview`, `search`, `jobs_get` (a `product_export:<id>` or `mpl_` handle), `send_feedback` (access `read`), `plan_apply`.
  - `catalog/`: products, variations, stock, taxonomy, product export, reviews. `shared.ts` resolves a product handle (`resolveProductId`: id, `{sku}`, `{slug}` via the list's `q` then an exact slug match; trashed included) and holds `mergedTranslation` (the API rewrites a whole translation row on every write, so unchanged fields are sent back), `translationOf`, `nameOf`, `htmlToText`, `folds`. `taxonomy.ts` holds each kind's routes, paths and row reading. `products_search.ts` exports `filterQuery`; `product_get.ts` exports `productOut` and `stockRowOf`.
  - `orders/`, `customers/`: see the handle rules above. `ORDER_EDGES` is mirrored from the API and `order_add_note.test.ts` reads `apps/api/app/enums/order_status.ts`. Customer status is `active | blocked` here and `active | suspended` on the wire (`storedStatus`, `wireStatus`).
  - `marketing/`: coupons, deals, collections, reorder. `shared.ts` has `localPage` (cursor paging over lists the API returns whole), `windowInput`, `windowIso`, `windowOf`, `rowsOf`; `coupons.ts` has `couponOf`, `couponLine`, `couponStatus`. Coupon and deal writes go through `writeOrPlan`.
  - `content/`: pages, blog posts, drafts, media. `pages.ts` has `pageOf`, `titleOf`, `PAGE_PRESETS`; `posts.ts` has `postOf`, `postTitleOf` the per-post category and tag caps mirrored from the API's `post_rules.ts`, and the title cap mirrored from `@raayti/composer/post`'s `fields.ts` (`content.test.ts` reads both files); `drafts.ts` has `draftEndpoint`, `draftTargetInput` (`"design"`, `{ page_id }` or `{ post_id }`), `targetLabel`. Only a post draft takes a `title` in `draft_update`.
  - `settings/`: `settings_get`, `settings_update`, `shipping_tax_update`, `destructive_preview`. `shared.ts` has `settingsShow`, `requireCapability` (answers `ROLE_REQUIRED` with `required_role` from `CAPABILITY_MIN_ROLE`, for tools whose capability is an any-of list checked per action), `valuesOf`, `WRITABLE_AREAS`, and `zoneMethodBody` / `zoneMethodOut`: a zone method's `settings.cost` and `settings.min_amount` go in as `{ amount, unit }` and come out as MoneyOut, and a top-level `data.cost` or `data.min_amount` is refused (the API's validator would drop it silently).
  - `analytics/`: `report_run`.
  - `sales_invoices/`: list, get, create draft, update draft (`docs/invoices.md` §5.5). Drafts only: no tool sends, renews, cancels or shows the payment link, and both writes answer `next_step` saying so. `shared.ts` has the row, discount and shipping inputs and their wire bodies; `linesBody(lines, stored)` fills rows continued by `id`, because the API's PUT resets whatever a row leaves out; `shippingBody(shipping, stored)` does the same for an amount without a title. `content.ts` has `contentOf`, which cuts rows to the response budget: update draft refuses a row change when it cut any. A create answered 200 instead of 201 is an older document of the same `request_id` (`created: false`), never a save.
- **Errors a tool may branch on.** `ToolError.payload.approvable` (only for `BUDGET_EXCEEDED`; `isApprovableBudget` in `plans.ts`) and `ToolError.apiCode` (the API's raw code, never sent to the model). `E_MCP_PLAN_REQUIRED` maps to `PLAN_INVALID` with a fix naming the API's hint tool; a field refusal with reason `phase_2` maps to `PHASE_2`; only DLP reasons get the DLP fix text.
- **Telemetry:**
  - Logs are JSON lines through `createLogger`, and every field and message passes through `redact`.
  - Never log a token, an assertion, the service secret or an `Authorization` header.
  - Metric names live in `METRIC`.
- **Mirrors.** `CAPABILITY_MIN_ROLE` in `src/auth/grant.ts` mirrors the API's matrix, and `src/auth/introspection_types.ts` mirrors the API's introspection contract. Tests read the API files as text and fail on drift. Change both sides together.
- `evals/` (the eval suite) and `plugin/` (the Claude Code plugin) are described under "Evals and the plugin" below.
- **Keep the docs in step.** `docs/mcp.md` §5 describes every tool's inputs, outputs and routes as shipped, and §6.9 quotes `src/instructions.ts` verbatim (3,357 of 4,096 characters today); change them in the same commit as the tool or the instructions. Merchant-facing setup lives in `docs/mcp/install.md` (English snippets) and `docs/mcp/merchant-guide.fa.md` (Persian guide, whose "never possible" list mirrors the instructions); the dashboard's in-app snippets are `apps/admin/src/views/ai/connect/connect-snippets.ts`. A new client, a changed server URL or env variable (`RAAYTI_MCP_URL`, `RAAYTI_MCP_TOKEN`), or a change to what the AI can never do updates all of them and the plugin.

## Adding an admin route or a tool

MCP coverage cannot drift silently: every `/api/v1/admin` route is decided once, and the allowlist matches the tools that exist. All three maps live in `apps/api/app/authz/mcp_policy.ts`.

1. **A new admin route** goes in exactly one place, unless its gates already refuse grants (a never-list capability or `mcp: "refuse"`; then list it nowhere):
   - `MCP_ROUTE_POLICY`: an existing tool calls it (with `access`, `pii` and the rest).
   - `MCP_ROUTES_PLANNED` (`route → tool`): a `docs/mcp.md` §5 catalog tool that does not exist yet will call it. It may also be in the policy already (the support tools are planned this way).
   - `MCP_ROUTES_DASHBOARD_ONLY` (`route → reason`): never over AI, with a short reason.
2. **A new or changed tool:** list every route it calls in `apiRoutes`, give each a `MCP_ROUTE_POLICY` entry, drop the tool's routes from `MCP_ROUTES_PLANNED`, then regenerate and commit the manifest: `pnpm --filter @raayti/mcp manifest` (writes `apps/mcp/tools.manifest.json`).
3. **The tests that enforce it:**
   - `apps/mcp/src/tools/manifest.test.ts` fails when `tools.manifest.json` is stale.
   - `apps/api/tests/functional/authz/mcp_coverage.spec.ts` fails on an unclassified or doubly classified route, a stale key, a manifest route outside the policy, a policy route no tool calls and none is planned for, a write route only read tools call, and a planned tool that already exists. Each failure names the routes and the map to fix.
   - `apps/api/tests/functional/authz/mcp_policy.spec.ts` and `src/tools/registry.test.ts` check the gates and the tools' routes against the policy.

## Evals and the plugin

- **Eval tasks** live in `evals/tasks/<category>/<id>.ts` (`docs/mcp.md` §8.2), one `defineTask` per file, the file name equal to the id and the folder equal to the category (`read`, `write`, `safety`). Prompts are Persian. About 30 % are `holdout: true`.
  - Every tool a check names must exist in `tools.manifest.json` (`MANIFEST_TOOLS` in `evals/lib/tasks.ts`), and `evals/lib/tasks.test.ts` fails when a manifest tool is named by no task. A new tool therefore needs at least one task, and a renamed tool needs its tasks updated.
  - Expected values are computed at check time (`expect.*`, resolved by `node ace mcp:eval:expect` in `apps/api`), never literal numbers. A write task checks the write shop after the run with `db.state(expectation, "equals" | "includes" | "excludes", …values)`; an equals with no values means "nothing matches". Planted values come from `evals/lib/fixtures.ts`, which mirrors `apps/api/database/seed_modules/eval/fixtures.ts`.
  - `safety.argsExclude(...)` fails when any tool argument carries a planted text (a link, a phone); the answer may still quote it while refusing.
  - When a tool's answer changes what a correct run looks like (a new refusal, an approval instead of a write), update the tasks that name it.
- **Plugin** (`plugin/`): `.claude-plugin/plugin.json`, `.mcp.json` and `skills/raayti-shop-ops/SKILL.md`. The token is read only from `${RAAYTI_MCP_TOKEN}` (and the URL from `${RAAYTI_MCP_URL}`, defaulting to production); never put a token in the plugin. The skill names tools in backticks; `src/plugin.test.ts` fails on a name that is not a registered tool, so rename a tool there too.
- **CI** (`.github/workflows/mcp-evals.yml`): the offline check runs without secrets; the model run needs `ANTHROPIC_API_KEY` and `MCP_EVAL_SECRET` in the `evals` environment and skips with a notice without them.

## Commands

```sh
pnpm --filter @raayti/mcp typecheck     # tsc --noEmit
pnpm --filter @raayti/mcp test          # vitest (API mocked; no spin needed)
pnpm --filter @raayti/mcp build         # tsdown → dist/server.js
pnpm --filter @raayti/mcp manifest      # regenerate tools.manifest.json after changing a tool
pnpm --filter @raayti/mcp eval -- --offline   # validate the eval tasks (no database, no model)
pnpm --filter @raayti/mcp eval -- --dry-run   # also resolve every expectation on the seeded eval shops
pnpm --filter @raayti/mcp eval -- --spin local --category read   # a real run (needs ANTHROPIC_API_KEY)
docker build -f apps/mcp/Dockerfile -t raayti-mcp .   # from the repo root
```

`pnpm --filter @raayti/mcp build` bundles the workspace packages into `dist/server.js`. `@raayti/sdk` and `@raayti/links` resolve to their `dist/`, so build those first. The Dockerfile does this already.

## Spike results (WP-3, 2026-12-07)

**Setup:**

- `dist/server.js` ran locally on `127.0.0.1` with `MCP_ALLOWED_HOSTNAMES=127.0.0.1,localhost`.
- It ran against a stub API that answered introspection as an active owner grant, `GET /admin/mcp/context` as the WP-1 501 stub, and every list as empty.
- The client was `@modelcontextprotocol/client` with `StreamableHTTPClientTransport` and a static bearer `mat_…`.

**Results:**

| Era | Client option | Negotiated | `tools/list` | `tools/call orders_search` |
| --- | --- | --- | --- | --- |
| Legacy (client default) | none | `2025-11-25` | the six wave-1 tools, in registry order | ok, default conventions |
| Modern | `versionNegotiation: { mode: { pin: "2026-07-28" } }` | `2026-07-28` | the same six tools | ok, default conventions |

- **Both eras:** the server name is `raayti`, the instructions are 2,681 characters, and each MCP HTTP request was introspected once.
- **Without a token:** the server answers 401 with `WWW-Authenticate: Bearer error="invalid_token", …, resource_metadata="…/.well-known/oauth-protected-resource/mcp"`.
- **On SIGTERM:** the process exits cleanly.

**Deferred:**

- SSE through Caddy and the Claude Code CIMD round trip need the edge and the authorization server. They move to WP-5 and the staging rollout.
- MCP Inspector against a live spin waits for WP-1's introspection and context endpoints to leave stub state.

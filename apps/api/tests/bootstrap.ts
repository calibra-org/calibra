import { authApiClient } from "@adonisjs/auth/plugins/api_client";
import cache from "@adonisjs/cache/services/main";
import app from "@adonisjs/core/services/app";
import testUtils from "@adonisjs/core/services/test_utils";
import drive from "@adonisjs/drive/services/main";
import limiter from "@adonisjs/limiter/services/main";
import db from "@adonisjs/lucid/services/db";
import { ApiClient, apiClient, ApiRequest } from "@japa/api-client";
import { assert } from "@japa/assert";
import { openapi } from "@japa/openapi-assertions";
import { pluginAdonisJS } from "@japa/plugin-adonisjs";
import type { Config } from "@japa/runner/types";
import { resolve } from "node:path";

import { isMemberRole } from "#authz/roles";
import { flushMcpWrites } from "#services/ai/request_log";
import { flushLastUsedWrites, resetLastUsedWrites } from "#services/auth/access_tokens_provider";
import { ephemeralStore } from "#services/ephemeral_store";
import { setDomainProbeAdapters } from "#services/platform/domain_probe_service";
import { bootstrapTestRoles, ensureTestTenant, seedTestTenant, TEST_TENANT_SLUG } from "#tests/helpers/tenant";

/**
 * Control-plane + reference tables that must SURVIVE `testUtils.db().truncate()`. These hold
 * cross-tenant reference data (the reserved test tenant, plans, currencies, regions, the support
 * calendar / SLA matrix / topics the system seed writes once) — truncating
 * them between tests is wrong regardless: it deletes the fixed-id test tenant, leaving the
 * database-level `app.current_tenant` GUC pointing at a missing row, which fails every subsequent
 * per-tenant insert on `tenant_id_fkey`. Adonis' `db:truncate` only excludes the migration tables,
 * so we widen the exclusion list (see {@link patchTruncateExclusions}).
 */
const RESERVED_TRUNCATE_TABLES = [
    "tenants",
    "plans",
    "tenant_domains",
    "platform_users",
    "platform_access_tokens",
    "currencies",
    "regions",
    "region_translations",
    "support_business_calendar",
    "support_holidays",
    "support_sla_policies",
    "support_teams",
    "support_categories",
    "support_help_snippets",
    "support_macros",
];

const TRUNCATE_PATCH_FLAG = Symbol.for("raayti.test.truncatePatched");

/**
 * Monkeypatch `QueryClient.prototype.truncateAllTables` (test-process only) to prepend
 * {@link RESERVED_TRUNCATE_TABLES} to whatever exclude list a caller passes. `testUtils.db().truncate()`
 * runs `db:truncate` in-process via `ace.exec`, which calls `connection.truncateAllTables([migrations…])`
 * — patching the shared prototype covers every caller (direct truncate, `truncateAndCleanup`,
 * `testUtils.db().seed()`) and every connection without touching application code.
 */
function patchTruncateExclusions(): void {
    const proto = Object.getPrototypeOf(db.connection()) as {
        truncateAllTables: (exclude?: string[], schemas?: string[]) => Promise<void>;
        [TRUNCATE_PATCH_FLAG]?: boolean;
    };
    if (proto[TRUNCATE_PATCH_FLAG]) {
        return;
    }
    const original = proto.truncateAllTables;
    proto.truncateAllTables = async function patched(exclude, schemas) {
        const merged = [...new Set([...(exclude ?? []), ...RESERVED_TRUNCATE_TABLES, "accounts"])];
        await original.call(this, merged, schemas);
        /**
         * `accounts` is emptied with a DELETE, not a TRUNCATE: `TRUNCATE … CASCADE` would follow
         * `tenants.created_by_account_id` and wipe the reserved test tenant. The DELETE nulls that
         * column instead (ON DELETE SET NULL), and memberships are already truncated.
         */
        if (!(exclude ?? []).includes("accounts")) {
            await (this as unknown as { rawQuery(sql: string): Promise<unknown> }).rawQuery("DELETE FROM accounts");
        }
    };
    proto[TRUNCATE_PATCH_FLAG] = true;
}

/**
 * Every functional request carries the default tenant header so tenant-context middleware resolves
 * the shared test tenant — matching how the web/admin BFFs forward `X-Raayti-Tenant` in production.
 * A spec that needs a different (or missing/invalid) tenant overrides it with a later `.header(...)`.
 */
ApiClient.onRequest((request) => {
    request.header("X-Raayti-Tenant", TEST_TENANT_SLUG);
});

/**
 * Path to the test-only merged OpenAPI bundle produced by
 * `pnpm --filter @raayti/api-docs run build:test-spec`. The `pretest` hook in
 * this package's `package.json` regenerates it before every `node ace test`
 * run, so the assertions always validate against the latest hand-authored spec.
 */
const API_SPEC_PATH = resolve(import.meta.dirname, "../../../docs/api/dist/_merged.test.json");

/**
 * `.loginAs(user)` picks the guard from the user (`docs/multi-workspace.md` §2.3): a membership row
 * (`owner` / `admin` / `staff`) signs in through the `staff` guard, which mints a global account
 * token (`act_`) for its account; a shopper keeps the default `api` guard (`oat_`). Specs therefore
 * write `.loginAs(member)` for admin routes; `.withGuard("staff" | "api").loginAs(…)` still forces
 * a guard (e.g. to prove a shopper token is refused on an admin route).
 */
function memberAwareLoginAs() {
    ApiRequest.macro("loginAs", function (this: ApiRequest, user: { role?: string }, ...args: unknown[]) {
        (this as unknown as { authData: unknown }).authData = {
            guard: isMemberRole(user?.role) ? "staff" : "__default__",
            args: [user, ...args],
        };
        return this;
    });
}

export const plugins: Config["plugins"] = [
    assert(),
    openapi({ schemas: [API_SPEC_PATH] }),
    apiClient(),
    pluginAdonisJS(app),
    authApiClient(app),
    memberAwareLoginAs,
];

/**
 * Schema lifecycle for the whole test run. `migrate()` brings the test database up to the latest
 * migrations on startup and rolls it back to empty on teardown — pair with `truncate()` (per
 * `group.each.setup`) so data resets between tests without redoing migrations every time.
 *
 * Requires a separate test database (`raayti_test`) so the dev DB's seeded data survives test
 * runs. Configured in `.env.test`.
 */
export const runnerHooks: Required<Pick<Config, "setup" | "teardown">> = {
    setup: [
        /**
         * Migrate up, but deliberately DROP the cleanup `migrate()` returns (a full rollback on
         * teardown). The suite runs against a throwaway database and every group truncates between
         * tests, so the rollback buys nothing — and it is fragile: a down-migration that can't fit
         * leftover rows (e.g. restoring the single-tenant `settings_pkey` while per-tenant settings
         * rows remain) fails, and the runner then hangs until the CI step times out.
         */
        async () => {
            await testUtils.db().migrate();
        },
        async () => {
            patchTruncateExclusions();
            await bootstrapTestRoles();
            /**
             * Seed the SYSTEM reference set (currencies, plans, the 31 IR provinces) once, exactly
             * like every production deploy does. Without it, specs that need regions only passed
             * when some earlier spec in the same run happened to seed them — CI's sharding exposed
             * that (`tax_rate.region.unknown` on a shard where nothing ran the seeder first).
             * Runs after `bootstrapTestRoles()` (the admin role needs its grants first); these tables are in `RESERVED_TRUNCATE_TABLES`, so per-group truncation keeps them.
             */
            const { default: SystemSeeder } = await import("#database/seed_modules/system/system_seeder");
            await new SystemSeeder(db.connection("postgres_admin")).run();
            await seedTestTenant();
            /**
             * Japa never touches the network: every domain probe sees an offline resolver (each
             * lookup fails `ENOTFOUND`) unless a spec installs scripted adapters of its own.
             */
            const offline = () => Promise.reject(Object.assign(new Error("offline (tests)"), { code: "ENOTFOUND" }));
            setDomainProbeAdapters({ dns: { resolveCname: offline, resolve4: offline }, tls: offline });
            /**
             * The media bucket is faked for the whole run: Drive's fake disk persists to
             * `tmp/drive-fakes` on the local fs, so uploads exercise the real pipeline (sharp,
             * key layout, public URLs from `MEDIA_PUBLIC_URL`) without an S3/MinIO service in CI.
             * Specs assert on objects via `drive.use("media")` (the fake while it is active).
             */
            drive.fake("media");
            /** The private support-attachment bucket, faked the same way (`#services/support/attachment_storage`). */
            drive.fake("support");
            /**
             * Quiet hours default ON (22:00–08:00 Tehran), so a suite started late at night would
             * hold every order SMS. Pin the quiet-hours clock to noon Tehran; quiet-hours specs
             * set their own instants through `withQuietHoursClock` (`#tests/helpers/messaging`).
             */
            const { pinQuietHoursClockToNoon } = await import("#tests/helpers/messaging");
            pinQuietHoursClockToNoon();
        },
    ],
    teardown: [],
};

export const configureSuite: Config["configureSuite"] = (suite) => {
    /**
     * The cache lives in process-global state (Bentocache's in-memory L1, configured per
     * `config/cache.ts`). Wipe it before every test in every suite so stale entries from a
     * previous test never bleed into the current one — every test sees a cold cache.
     */
    suite.onGroup((group) => {
        group.each.setup(async () => {
            /** Token `last_used_at` writes run after their request; settle them before the next test truncates. */
            await flushLastUsedWrites();
            resetLastUsedWrites();
            /** The MCP request log, security events and grant touches are written after their request too. */
            await flushMcpWrites();
            await cache.clear();
            await cache.use("memory").clear();
            /** The staff guard's "seen today" markers (memory store under Japa). */
            ephemeralStore.resetMemory();
            /**
             * Re-ensure the reserved test tenant before every test. `suite.onGroup` hooks run after a
             * group's own `each.setup`, so this restores the tenant even after a spec that ran
             * `testUtils.db().truncate()` (+ reseed) wiped it — keeping the `app.current_tenant` GUC
             * default pointing at a row that exists for every subsequent per-tenant insert.
             */
            await ensureTestTenant();
        });
    });
    if (["browser", "functional", "e2e"].includes(suite.name)) {
        suite.setup(() => testUtils.httpServer().start());
        /**
         * Limiter buckets in the memory store live forever inside a single process; wiping
         * them per-test keeps the auth/payment/webhook caps from leaking across unrelated
         * specs (a register spec doesn't deserve a 429 because a previous spec consumed
         * the burst).
         */
        suite.onGroup((group) => {
            group.each.setup(async () => {
                await limiter.clear(["memory"]);
            });
        });
    }
};

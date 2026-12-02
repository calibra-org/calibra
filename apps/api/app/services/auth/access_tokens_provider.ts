import { AccessToken, DbAccessTokensProvider } from "@adonisjs/auth/access_tokens";
import type { DbAccessTokensProviderOptions } from "@adonisjs/auth/types/access_tokens";
import type { Secret } from "@adonisjs/core/helpers";
import logger from "@adonisjs/core/services/logger";
import type { LucidModel } from "@adonisjs/lucid/types/model";

import { maybeTenantContext } from "#services/tenant_context";

/**
 * How often a token's `last_used_at` is written. The column only feeds "last active" in the
 * sessions list, so minute precision is plenty, and one write a minute per token replaces one per
 * request (Jira and GitLab throttle the same column the same way).
 */
export const LAST_USED_WRITE_INTERVAL_MS = 60_000;

/** Tokens touched recently by this process, so a burst of parallel requests writes once. */
const recentlyTouched = new Map<string, number>();
const pendingTouches = new Set<Promise<void>>();

function lastUsedMs(value: Date | number | string | null | undefined): number | null {
    if (value === null || value === undefined) return null;
    const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
    return Number.isNaN(ms) ? null : ms;
}

/**
 * Whether this request should write the token's `last_used_at`: not when the stored value, or
 * this process's own last write, is younger than {@link LAST_USED_WRITE_INTERVAL_MS}. Marks the
 * token as touched when it answers yes.
 */
export function claimLastUsedWrite(
    key: string,
    storedLastUsed: Date | number | string | null | undefined,
    now = Date.now(),
): boolean {
    const stored = lastUsedMs(storedLastUsed);
    if (stored !== null && now - stored < LAST_USED_WRITE_INTERVAL_MS) return false;
    const mine = recentlyTouched.get(key);
    if (mine !== undefined && now - mine < LAST_USED_WRITE_INTERVAL_MS) return false;
    if (recentlyTouched.size > 10_000) {
        for (const [k, at] of recentlyTouched) if (now - at >= LAST_USED_WRITE_INTERVAL_MS) recentlyTouched.delete(k);
    }
    recentlyTouched.set(key, now);
    return true;
}

/** Waits for the `last_used_at` writes still in flight. Tests and graceful shutdown use it. */
export async function flushLastUsedWrites(): Promise<void> {
    await Promise.all(pendingTouches);
}

/** Forgets which tokens were touched, so a test starts from a clean slate. */
export function resetLastUsedWrites(): void {
    recentlyTouched.clear();
}

/**
 * `DbAccessTokensProvider` with a request-safe `verify()`.
 *
 * The stock `verify()` reads the token row and then writes its `last_used_at` on two fresh pool
 * connections. A tenant request already holds one pool connection for its whole life (the
 * request transaction, see `tenant_context_middleware`), so with `pool.max` requests in flight
 * every request holds a connection and waits for another: the pool deadlocks, and each request
 * fails after Knex's 60 s acquire timeout (docs/performance-round-2.md, F1).
 *
 * Here the read rides the request transaction when one is open (`auth_access_tokens` has no RLS,
 * so the GUC changes nothing), and the `last_used_at` write is throttled to once a minute per
 * token and never awaited by the request: it runs on its own pool connection after the request
 * has moved on, so it can wait for a free connection without holding one. A failed write is
 * logged and dropped; the column is informational. The write also happens only after the secret
 * verified, so guessing a token's secret never bumps it.
 *
 * Everything else (`create`, `delete`, `all`, …) is the stock provider.
 */
export class RequestAccessTokensProvider<TokenableModel extends LucidModel> extends DbAccessTokensProvider<TokenableModel> {
    static override forModel<TokenableModel extends LucidModel>(
        model: DbAccessTokensProviderOptions<TokenableModel>["tokenableModel"],
        options?: Omit<DbAccessTokensProviderOptions<TokenableModel>, "tokenableModel">,
    ): RequestAccessTokensProvider<TokenableModel> {
        return new RequestAccessTokensProvider<TokenableModel>({ tokenableModel: model, ...options });
    }

    override async verify(tokenValue: Secret<string>): Promise<AccessToken | null> {
        const decoded = AccessToken.decode(this.prefix, tokenValue.release());
        if (!decoded) return null;

        const store = maybeTenantContext();
        const client = store?.isOpen ? store.trx : await this.getDb();
        const dbRow = await client.query().from(this.table).where({ id: decoded.identifier, type: this.type }).limit(1).first();
        if (!dbRow) return null;

        const accessToken = this.dbRowToAccessToken(dbRow);
        if (!accessToken.verify(decoded.secret) || accessToken.isExpired()) return null;

        if (claimLastUsedWrite(`${this.table}:${dbRow.id}`, dbRow.last_used_at)) {
            const now = new Date();
            accessToken.lastUsedAt = now;
            this.#touch(dbRow.id, dbRow.type, now);
        }
        return accessToken;
    }

    #touch(id: string | number, type: string, at: Date): void {
        const write = this.getDb()
            .then((db) => db.from(this.table).where({ id, type }).update({ last_used_at: at }))
            .then(
                () => undefined,
                (error: unknown) => {
                    logger.warn({ err: error, table: this.table }, "access token last_used_at write failed");
                },
            )
            .finally(() => pendingTouches.delete(write));
        pendingTouches.add(write);
    }
}

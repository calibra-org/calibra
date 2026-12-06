import db from "@adonisjs/lucid/services/db";

/**
 * SQL statement and payload budgets for functional tests (docs/performance-round-2.md §7.3).
 *
 * `recordStatements` listens to Knex's `query` event on the app connection (`postgres`, where
 * every request and its transaction run; pass `connections` to add `postgres_admin`, where account
 * token touches land) for the duration of `fn`, and returns what `fn` returned
 * plus each statement's SQL. Transaction queries bubble up to the connection's Knex instance, so
 * `BEGIN`, `set_config`, the token and user reads and `COMMIT` are all counted. The test process
 * also serves the requests, so a request made inside `fn` is fully counted once its response is
 * back; a write a request leaves running after it answers (the throttled `last_used_at` touch) may
 * or may not land inside the window, so budgets read {@link requestStatements} instead.
 */
export async function recordStatements<T>(
    fn: () => Promise<T>,
    connections: readonly string[] = ["postgres"],
): Promise<{ result: T; statements: string[] }> {
    const clients = connections.map((name) => db.connection(name).getWriteClient());
    const statements: string[] = [];
    const listener = (query: { sql: string }) => statements.push(query.sql);
    for (const knex of clients) knex.on("query", listener);
    try {
        const result = await fn();
        return { result, statements };
    } finally {
        for (const knex of clients) knex.off("query", listener);
    }
}

/** The statements a request ran, without the asynchronous `last_used_at` touch. */
export function requestStatements(statements: string[]): string[] {
    return statements.filter((sql) => !/^update "(?:auth|platform|account)_access_tokens" set "last_used_at"/i.test(sql));
}

/**
 * The statements every authenticated tenant request runs before its handler's own work: a shopper
 * token (`auth_access_tokens` + the user by id) or the staff guard (`account_access_tokens`, the
 * account's public columns, the membership by tenant and account, and its first-request-of-the-day
 * `last_login_at` stamp).
 */
export const FIXED_STATEMENT_PATTERNS: readonly RegExp[] = [
    /^BEGIN;?$/i,
    /^SELECT set_config\(/i,
    /from "auth_access_tokens"/i,
    /from "users" where "id"/i,
    /from "account_access_tokens"/i,
    /from "accounts" where "id"/i,
    /from "users" where "tenant_id" = \$\d+ and "account_id"/i,
    /^update "users" set "last_login_at"/i,
    /^COMMIT;?$/i,
];

/** How many of `statements` are the fixed per-request ones ({@link FIXED_STATEMENT_PATTERNS}). */
export function fixedStatementCount(statements: string[]): number {
    return statements.filter((sql) => FIXED_STATEMENT_PATTERNS.some((pattern) => pattern.test(sql))).length;
}

/** The UTF-8 size of a response body, as sent: the budget unit for payload tests. */
export function payloadBytes(body: unknown): number {
    return Buffer.byteLength(typeof body === "string" ? body : JSON.stringify(body), "utf8");
}

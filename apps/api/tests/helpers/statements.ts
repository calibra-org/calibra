import db from "@adonisjs/lucid/services/db";

/**
 * SQL statement and payload budgets for functional tests (docs/performance-round-2.md §7.3).
 *
 * `recordStatements` listens to Knex's `query` event on the app connection (`postgres`, where
 * every request and its transaction run) for the duration of `fn`, and returns what `fn` returned
 * plus each statement's SQL. Transaction queries bubble up to the connection's Knex instance, so
 * `BEGIN`, `set_config`, the token and user reads and `COMMIT` are all counted. The test process
 * also serves the requests, so a request made inside `fn` is fully counted once its response is
 * back; a write a request leaves running after it answers (the throttled `last_used_at` touch) may
 * or may not land inside the window, so budgets read {@link requestStatements} instead.
 */
export async function recordStatements<T>(fn: () => Promise<T>): Promise<{ result: T; statements: string[] }> {
    const knex = db.connection("postgres").getWriteClient();
    const statements: string[] = [];
    const listener = (query: { sql: string }) => statements.push(query.sql);
    knex.on("query", listener);
    try {
        const result = await fn();
        return { result, statements };
    } finally {
        knex.off("query", listener);
    }
}

/** The statements a request ran, without the asynchronous `last_used_at` touch. */
export function requestStatements(statements: string[]): string[] {
    return statements.filter((sql) => !/^update "(?:auth|platform)_access_tokens" set "last_used_at"/i.test(sql));
}

/** The statements every authenticated tenant request runs before its handler's own work. */
export const FIXED_STATEMENT_PATTERNS: readonly RegExp[] = [
    /^BEGIN;?$/i,
    /^SELECT set_config\(/i,
    /from "auth_access_tokens"/i,
    /from "users" where "id"/i,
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

import { promises as fs } from "node:fs";
import { dirname, join } from "node:path";

/**
 * LOCAL-DEV ONLY. The polite, cached, adaptive HTTP fetcher behind `dev:demo-catalog-images` and
 * `dev:demo-shop`. Never imported by request-serving code.
 *
 * Two independent pools:
 *
 * - **api** — JSON calls (`api.digikala.com`, digistyle's API): `concurrency` requests in flight
 *   behind a token bucket of `rps` requests per second.
 * - **cdn** — image bytes from the static CDN: `imageConcurrency` in flight, no artificial delay (a
 *   CDN is built for parallel image fetches).
 *
 * **Adaptive back-off**: a 429, a 403 / WAF HTML page where JSON was expected, a 503 or a timeout
 * halves the pool's concurrency and rate, honours `Retry-After`, and pauses the pool with
 * exponential back-off plus jitter before retrying (at most {@link MAX_ATTEMPTS} tries). A run of
 * successes recovers the limits gradually. After {@link HALT_AFTER_BLOCKS} consecutive blocked
 * responses the fetcher **halts**: every later call resolves to `null` and the caller stops cleanly
 * (everything already fetched is cached, so a re-run resumes). It never tries to get around a block
 * — no proxies, no header tricks beyond a normal browser user agent, no cookies, GET only.
 *
 * Every successful body is written to the cache before it is returned; a cached body is served
 * without touching the network unless `refresh` is set.
 */

/** A normal desktop browser UA — the API answers plain GETs, it just expects a browser-shaped client. */
export const BROWSER_USER_AGENT =
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/** Tries per request (first attempt included) while the pool backs off. */
export const MAX_ATTEMPTS = 4;
/** Consecutive blocked responses (across the pool) that halt the whole run. */
export const HALT_AFTER_BLOCKS = 8;
/** Successes in a row before a backed-off pool steps its limits back up. */
const RECOVER_AFTER = 15;
/** Largest body accepted for a binary download. */
const MAX_BINARY_BYTES = 12 * 1024 * 1024;

export interface PoolLimits {
    concurrency: number;
    /** Requests per second; `Infinity` disables the token bucket. */
    rps: number;
}

export interface CrawlFetcherOptions {
    cacheDir: string;
    api: PoolLimits;
    cdn: PoolLimits;
    refresh?: boolean;
    /** Test seam — defaults to the global `fetch`. */
    fetchImpl?: typeof fetch;
    /** Test seam — defaults to `setTimeout`. */
    sleep?: (ms: number) => Promise<void>;
    /** One line per skipped request (HTTP error, unexpected body, given up after back-off). */
    onFailure?: (message: string) => void;
    /** One line per back-off / recovery / halt, for the progress log. */
    onEvent?: (message: string) => void;
    /** Request timeout in ms (default 20s). */
    timeoutMs?: number;
}

export interface FetchStats {
    network: number;
    cached: number;
    failed: number;
    blocked: number;
    backoffs: number;
}

type Outcome =
    | { kind: "ok"; body: Buffer; contentType: string }
    | { kind: "skip"; reason: string }
    | { kind: "blocked"; reason: string; retryAfterMs: number | null };

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * One adaptive pool: a concurrency gate plus an optional token bucket, both of which shrink on a
 * block and grow back after a run of successes.
 */
class AdaptivePool {
    private active = 0;
    private readonly waiters: Array<() => void> = [];
    private tokens: number;
    private lastRefill = Date.now();
    private pausedUntil = 0;
    private streak = 0;
    concurrency: number;
    rps: number;

    constructor(
        readonly name: string,
        private readonly max: PoolLimits,
        private readonly sleep: (ms: number) => Promise<void>,
        private readonly onEvent: (message: string) => void,
    ) {
        this.concurrency = Math.max(1, Math.floor(max.concurrency));
        this.rps = max.rps > 0 ? max.rps : Number.POSITIVE_INFINITY;
        this.tokens = Number.isFinite(this.rps) ? Math.max(1, this.rps) : 0;
    }

    async acquire(): Promise<void> {
        while (this.active >= this.concurrency) {
            await new Promise<void>((resolve) => this.waiters.push(resolve));
        }
        this.active += 1;
        await this.waitForPause();
        await this.takeToken();
    }

    release(): void {
        this.active -= 1;
        this.waiters.shift()?.();
    }

    private async waitForPause(): Promise<void> {
        /** One wait for the remaining pause; a back-off that lands meanwhile pauses the next caller. */
        const wait = this.pausedUntil - Date.now();
        if (wait > 0) await this.sleep(wait);
    }

    private async takeToken(): Promise<void> {
        if (!Number.isFinite(this.rps)) return;
        for (;;) {
            const now = Date.now();
            this.tokens = Math.min(Math.max(1, this.rps), this.tokens + ((now - this.lastRefill) / 1000) * this.rps);
            this.lastRefill = now;
            if (this.tokens >= 1) {
                this.tokens -= 1;
                return;
            }
            await this.sleep(Math.ceil(((1 - this.tokens) / this.rps) * 1000));
        }
    }

    /** Halve the limits and pause the pool for `max(Retry-After, 2^attempt s ± jitter)`. */
    backOff(attempt: number, retryAfterMs: number | null): number {
        this.streak = 0;
        this.concurrency = Math.max(1, Math.floor(this.concurrency / 2));
        if (Number.isFinite(this.rps)) this.rps = Math.max(0.25, this.rps / 2);
        const exponential = 1000 * 2 ** attempt;
        const jitter = Math.random() * 0.3 * exponential;
        const wait = Math.max(retryAfterMs ?? 0, exponential + jitter);
        this.pausedUntil = Math.max(this.pausedUntil, Date.now() + wait);
        this.onEvent(
            `${this.name}: backing off ${Math.round(wait / 100) / 10}s (concurrency ${this.concurrency}, ${Number.isFinite(this.rps) ? `${this.rps.toFixed(2)} req/s` : "no rate cap"})`,
        );
        return wait;
    }

    /** Count a success; after a streak, step concurrency up by one and the rate by 25%. */
    succeeded(): void {
        this.streak += 1;
        if (this.streak < RECOVER_AFTER) return;
        this.streak = 0;
        const before = `${this.concurrency}/${this.rps}`;
        this.concurrency = Math.min(Math.max(1, Math.floor(this.max.concurrency)), this.concurrency + 1);
        if (Number.isFinite(this.max.rps) && this.max.rps > 0) this.rps = Math.min(this.max.rps, this.rps * 1.25);
        if (before !== `${this.concurrency}/${this.rps}`) {
            this.onEvent(`${this.name}: recovering (concurrency ${this.concurrency}, ${this.rps.toFixed(2)} req/s)`);
        }
    }
}

export class CrawlFetcher {
    readonly stats: FetchStats = { network: 0, cached: 0, failed: 0, blocked: 0, backoffs: 0 };
    readonly startedAt = Date.now();
    halted = false;
    private consecutiveBlocks = 0;
    private readonly api: AdaptivePool;
    private readonly cdn: AdaptivePool;
    private readonly sleep: (ms: number) => Promise<void>;

    constructor(private readonly options: CrawlFetcherOptions) {
        this.sleep = options.sleep ?? defaultSleep;
        const onEvent = (message: string) => options.onEvent?.(message);
        this.api = new AdaptivePool("api", options.api, this.sleep, onEvent);
        this.cdn = new AdaptivePool("cdn", options.cdn, this.sleep, onEvent);
    }

    get cacheDir(): string {
        return this.options.cacheDir;
    }

    /** Network requests per second of wall time since the fetcher was created. */
    requestsPerSecond(): number {
        const seconds = Math.max(0.001, (Date.now() - this.startedAt) / 1000);
        return this.stats.network / seconds;
    }

    /** Absolute cache path of a relative key. */
    pathFor(relativePath: string): string {
        return join(this.options.cacheDir, relativePath);
    }

    /** Whether `relativePath` is already cached (and `refresh` is off). */
    async isCached(relativePath: string): Promise<boolean> {
        return !this.options.refresh && (await exists(this.pathFor(relativePath)));
    }

    /**
     * JSON from `url`, cached at `relativePath`. `null` when the request failed, the body was not
     * JSON, or the fetcher halted. `accept` decides whether a parsed body counts as a real answer
     * (e.g. Digikala's `{status: 200}` envelope) — a rejected body is skipped, not cached.
     */
    async json(url: string, relativePath: string, accept?: (body: unknown) => boolean): Promise<unknown> {
        const path = this.pathFor(relativePath);
        if (!this.options.refresh && (await exists(path))) {
            try {
                const cached: unknown = JSON.parse(await fs.readFile(path, "utf8"));
                this.stats.cached += 1;
                return cached;
            } catch {
                /** A corrupt cache entry is refetched below. */
            }
        }
        const body = await this.fetchWithBackoff(this.api, url, "json");
        if (body === null) return null;
        let parsed: unknown;
        try {
            parsed = JSON.parse(body.toString("utf8"));
        } catch {
            this.fail(`${url}: response is not JSON`);
            return null;
        }
        if (accept && !accept(parsed)) {
            this.fail(`${url}: unexpected JSON payload`);
            return null;
        }
        await writeFileAtomic(path, Buffer.from(JSON.stringify(parsed)));
        return parsed;
    }

    /**
     * Binary download through the CDN pool, cached at `relativePath`; resolves to the absolute cache
     * path. `validate` rejects bodies that are not what was asked for (HTML error pages etc.).
     */
    async binary(
        url: string,
        relativePath: string,
        validate: (bytes: Buffer, contentType: string) => boolean,
    ): Promise<string | null> {
        const path = this.pathFor(relativePath);
        if (!this.options.refresh && (await exists(path))) {
            this.stats.cached += 1;
            return path;
        }
        const body = await this.fetchWithBackoff(this.cdn, url, "binary", validate);
        if (body === null) return null;
        await writeFileAtomic(path, body);
        return path;
    }

    private async fetchWithBackoff(
        pool: AdaptivePool,
        url: string,
        expect: "json" | "binary",
        validate?: (bytes: Buffer, contentType: string) => boolean,
    ): Promise<Buffer | null> {
        for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
            if (this.halted) return null;
            await pool.acquire();
            let outcome: Outcome;
            try {
                if (this.halted) return null;
                outcome = await this.once(url, expect);
            } finally {
                pool.release();
            }
            if (outcome.kind === "ok") {
                if (validate && !validate(outcome.body, outcome.contentType)) {
                    this.fail(
                        `${url}: unexpected body (${outcome.contentType || "no content-type"}, ${outcome.body.byteLength} bytes)`,
                    );
                    return null;
                }
                this.consecutiveBlocks = 0;
                pool.succeeded();
                return outcome.body;
            }
            if (outcome.kind === "skip") {
                this.consecutiveBlocks = 0;
                this.fail(`${url}: ${outcome.reason}`);
                return null;
            }
            this.stats.blocked += 1;
            this.consecutiveBlocks += 1;
            if (this.consecutiveBlocks >= HALT_AFTER_BLOCKS) {
                this.halted = true;
                this.options.onEvent?.(
                    `halting: ${this.consecutiveBlocks} blocked responses in a row (last: ${outcome.reason}). Everything fetched so far is cached — re-run later to resume.`,
                );
                this.fail(`${url}: ${outcome.reason} (run halted)`);
                return null;
            }
            if (attempt === MAX_ATTEMPTS) {
                this.fail(`${url}: ${outcome.reason} (gave up after ${MAX_ATTEMPTS} tries)`);
                return null;
            }
            this.stats.backoffs += 1;
            /** The pool is now paused; the retry (like every request of the pool) waits it out in `acquire()`. */
            pool.backOff(attempt, outcome.retryAfterMs);
        }
        return null;
    }

    /** One GET, classified. Never throws. */
    private async once(url: string, expect: "json" | "binary"): Promise<Outcome> {
        this.stats.network += 1;
        let response: Response;
        try {
            response = await (this.options.fetchImpl ?? fetch)(url, {
                headers: {
                    "user-agent": BROWSER_USER_AGENT,
                    accept: expect === "json" ? "application/json, text/plain, */*" : "image/*, video/*;q=0.8, */*;q=0.5",
                    "accept-language": "fa-IR,fa;q=0.9,en;q=0.6",
                },
                signal: AbortSignal.timeout(this.options.timeoutMs ?? 20_000),
            });
        } catch (error) {
            const name = (error as Error).name;
            if (name === "TimeoutError" || name === "AbortError")
                return { kind: "blocked", reason: "timeout", retryAfterMs: null };
            return { kind: "blocked", reason: (error as Error).message, retryAfterMs: null };
        }
        const contentType = response.headers.get("content-type") ?? "";
        if (response.status === 429 || response.status === 503 || response.status === 403) {
            await response.arrayBuffer().catch(() => null);
            return {
                kind: "blocked",
                reason: `HTTP ${response.status}`,
                retryAfterMs: parseRetryAfter(response.headers.get("retry-after")),
            };
        }
        if (!response.ok) {
            await response.arrayBuffer().catch(() => null);
            return { kind: "skip", reason: `HTTP ${response.status}` };
        }
        let body: Buffer;
        try {
            body = Buffer.from(await response.arrayBuffer());
        } catch (error) {
            return { kind: "blocked", reason: (error as Error).message, retryAfterMs: null };
        }
        if (expect === "json" && contentType.includes("text/html")) {
            /** A WAF challenge page served with 200 instead of the JSON the endpoint always returns. */
            return { kind: "blocked", reason: "HTML challenge page instead of JSON", retryAfterMs: null };
        }
        if (body.byteLength > MAX_BINARY_BYTES) return { kind: "skip", reason: `body too large (${body.byteLength} bytes)` };
        return { kind: "ok", body, contentType };
    }

    private fail(message: string): void {
        this.stats.failed += 1;
        this.options.onFailure?.(message);
    }
}

/** `Retry-After` as seconds or an HTTP date → milliseconds; capped at 5 minutes. */
export function parseRetryAfter(value: string | null): number | null {
    if (!value) return null;
    const seconds = Number(value);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.min(300_000, seconds * 1000);
    const date = Date.parse(value);
    return Number.isNaN(date) ? null : Math.min(300_000, Math.max(0, date - Date.now()));
}

export async function exists(path: string): Promise<boolean> {
    try {
        await fs.access(path);
        return true;
    } catch {
        return false;
    }
}

export async function writeFileAtomic(path: string, bytes: Buffer): Promise<void> {
    await fs.mkdir(dirname(path), { recursive: true });
    const tmp = `${path}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    await fs.writeFile(tmp, bytes);
    await fs.rename(tmp, path);
}

/** Run `worker` over `items` with at most `limit` in flight; results keep input order. */
export async function mapConcurrent<T, R>(
    items: T[],
    limit: number,
    worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
    const results: R[] = Array.from({ length: items.length });
    let next = 0;
    const lanes = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
        for (let index = next++; index < items.length; index = next++) {
            results[index] = await worker(items[index]!, index);
        }
    });
    await Promise.all(lanes);
    return results;
}

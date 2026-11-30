import logger from "@adonisjs/core/services/logger";

/**
 * Per-tenant debounce buffer: everything queued for one tenant within `windowMs` of the first item
 * is merged and handed to `flush` once. Used by after-commit side effects that would otherwise fire
 * once per write (an admin saving a product with its variations and stock is a burst of busts): the
 * storefront revalidation webhook and the search index sync.
 *
 * In-process only: a crash inside the window loses that window's work, which every caller tolerates
 * (each has a time-based safety net). `drain()` flushes everything now (specs, shutdown).
 */
export class TenantCoalescer<T> {
    private readonly pending = new Map<string, { value: T; timer: NodeJS.Timeout }>();
    private readonly inflight = new Set<Promise<void>>();

    constructor(
        private readonly options: {
            /** Merge window in ms (read on every enqueue, so config edits apply at once). */
            windowMs: () => number;
            /** A fresh accumulator. */
            empty: () => T;
            /** Fold `next` into `into` (mutate and return it). */
            merge: (into: T, next: T) => T;
            /** Deliver one tenant's merged value. Errors are logged, never thrown. */
            flush: (tenantId: string, value: T) => Promise<void>;
            /** Log label. */
            name: string;
        },
    ) {}

    /** Queue `value` for `tenantId`; the first enqueue of a window arms its timer. */
    add(tenantId: string | number | bigint, value: T): void {
        const key = String(tenantId);
        const existing = this.pending.get(key);
        if (existing) {
            this.options.merge(existing.value, value);
            return;
        }
        const entry = { value: this.options.merge(this.options.empty(), value), timer: undefined as unknown as NodeJS.Timeout };
        entry.timer = setTimeout(() => void this.flushTenant(key), Math.max(0, this.options.windowMs()));
        entry.timer.unref?.();
        this.pending.set(key, entry);
    }

    private flushTenant(key: string): Promise<void> {
        const entry = this.pending.get(key);
        if (!entry) return Promise.resolve();
        this.pending.delete(key);
        clearTimeout(entry.timer);
        const run = this.options
            .flush(key, entry.value)
            .catch((error) => logger.error({ err: error, tenant_id: key }, `${this.options.name}: flush failed`))
            .finally(() => this.inflight.delete(run));
        this.inflight.add(run);
        return run;
    }

    /** Flush every pending tenant now and wait for every flush in flight. */
    async drain(): Promise<void> {
        await Promise.all([...this.pending.keys()].map((key) => this.flushTenant(key)));
        await Promise.all(this.inflight);
    }

    /** Drop everything pending without flushing (specs). */
    clear(): void {
        for (const entry of this.pending.values()) clearTimeout(entry.timer);
        this.pending.clear();
    }

    /** Tenants with a pending window (specs). */
    pendingTenants(): string[] {
        return [...this.pending.keys()];
    }
}

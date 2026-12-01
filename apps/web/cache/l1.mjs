/**
 * The per-process first-level cache in front of Redis: a byte-bounded LRU shared by the three
 * handlers (keys are namespaced `isr:` / `uc:` / `mem:`). Sized by `CACHE_L1_MB` (default 64).
 * A `Map` keeps insertion order, so re-inserting on every hit makes the first key the coldest.
 */

const G = globalThis;

export class ByteLru {
    /** @param {number} maxBytes */
    constructor(maxBytes) {
        this.maxBytes = maxBytes;
        this.bytes = 0;
        /** @type {Map<string, { value: unknown, bytes: number }>} */
        this.map = new Map();
    }

    /** The value for `key` (and mark it recently used), or `undefined`. */
    get(key) {
        const slot = this.map.get(key);
        if (!slot) return undefined;
        this.map.delete(key);
        this.map.set(key, slot);
        return slot.value;
    }

    /** Store `value`, counted as `bytes`; anything larger than the whole budget is not kept. */
    set(key, value, bytes) {
        this.delete(key);
        if (bytes > this.maxBytes) return;
        this.map.set(key, { value, bytes });
        this.bytes += bytes;
        while (this.bytes > this.maxBytes) {
            const oldest = this.map.keys().next().value;
            if (oldest === undefined) break;
            this.delete(oldest);
        }
    }

    delete(key) {
        const slot = this.map.get(key);
        if (!slot) return;
        this.bytes -= slot.bytes;
        this.map.delete(key);
    }

    clear() {
        this.map.clear();
        this.bytes = 0;
    }

    get size() {
        return this.map.size;
    }
}

/** The process-wide L1 every handler shares. */
export function l1() {
    const mb = Number(process.env.CACHE_L1_MB);
    G.__calibraCacheL1 ??= new ByteLru((Number.isFinite(mb) && mb > 0 ? mb : 64) * 1024 * 1024);
    return G.__calibraCacheL1;
}

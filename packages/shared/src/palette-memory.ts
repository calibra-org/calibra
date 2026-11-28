/**
 * What a command palette remembers on this device, per signed-in operator: the things opened lately
 * (newest first) and how often + how recently each command ran (frecency), which lifts it in the
 * ranking. A per-viewer convenience only — storage may be missing or full (private window), in which
 * case nothing is remembered and the palette behaves the same.
 *
 * Framework-neutral: each panel creates its own store with {@link createPaletteMemory} under its own
 * namespace, so two panels on one origin never read each other's recents.
 */

/** An entity or command kept among the recents — enough to list it again without a request. */
export interface Remembered<Kind extends string = string> {
    kind: Kind;
    /** Stable id (`page:/orders`, `order:42`, …). */
    id: string;
    title: string;
    subtitle?: string;
}

export interface PaletteMemory<Kind extends string = string> {
    recent: Remembered<Kind>[];
    /** Per command id: `[count, lastUsedAtMs]`. */
    uses: Record<string, [number, number]>;
}

/** A panel's palette memory, bound to its storage namespace. */
export interface PaletteMemoryStore<Kind extends string = string> {
    read: (userId: number | string) => PaletteMemory<Kind>;
    /** Records that command `commandId` ran now, and (optionally) the thing it opened as most recent. */
    remember: (
        userId: number | string,
        commandId: string,
        thing: Remembered<Kind> | undefined,
        now?: number,
    ) => PaletteMemory<Kind>;
}

const RECENT_MAX = 8;
const USES_MAX = 150;
/** Use counts halve every seven days without use. */
const HALF_LIFE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Creates a palette memory stored under `${namespace}:${userId}` in `localStorage` (for example
 * `calibra.admin.palette`). Every read and write tolerates missing, full or corrupt storage.
 */
export function createPaletteMemory<Kind extends string = string>(namespace: string): PaletteMemoryStore<Kind> {
    const storageKey = (userId: number | string) => `${namespace}:${userId}`;
    const empty = (): PaletteMemory<Kind> => ({ recent: [], uses: {} });

    function read(userId: number | string): PaletteMemory<Kind> {
        try {
            const raw = localStorage.getItem(storageKey(userId));
            if (raw === null) return empty();
            const parsed = JSON.parse(raw) as Partial<PaletteMemory<Kind>>;
            return {
                recent: Array.isArray(parsed.recent) ? parsed.recent.slice(0, RECENT_MAX) : [],
                uses: parsed.uses !== null && typeof parsed.uses === "object" ? parsed.uses : {},
            };
        } catch {
            return empty();
        }
    }

    function write(userId: number | string, memory: PaletteMemory<Kind>): void {
        try {
            localStorage.setItem(storageKey(userId), JSON.stringify(memory));
        } catch {
            /** No storage, nothing remembered — the palette works the same. */
        }
    }

    function remember(
        userId: number | string,
        commandId: string,
        thing: Remembered<Kind> | undefined,
        now = Date.now(),
    ): PaletteMemory<Kind> {
        const memory = read(userId);
        const [count] = memory.uses[commandId] ?? [0, 0];
        let uses: Record<string, [number, number]> = { ...memory.uses, [commandId]: [count + 1, now] };
        const ids = Object.keys(uses);
        if (ids.length > USES_MAX) {
            ids.sort((a, b) => (uses[a]?.[1] ?? 0) - (uses[b]?.[1] ?? 0));
            uses = Object.fromEntries(ids.slice(ids.length - USES_MAX).map((id) => [id, uses[id] as [number, number]]));
        }
        const recent =
            thing === undefined ? memory.recent : [thing, ...memory.recent.filter((r) => r.id !== thing.id)].slice(0, RECENT_MAX);
        const next = { recent, uses };
        write(userId, next);
        return next;
    }

    return { read, remember };
}

/**
 * Frecency boost in `[0, 1)`: the use count on a log scale, decayed by time since last use — a
 * command used often lately ranks first, one used once long ago barely moves.
 */
export function boostOf(memory: PaletteMemory, now = Date.now()): (id: string) => number {
    return (id) => {
        const entry = memory.uses[id];
        if (entry === undefined) return 0;
        const [count, at] = entry;
        const weight = Math.log2(1 + count) * 0.5 ** ((now - at) / HALF_LIFE_MS);
        return 1 - 2 ** -weight;
    };
}

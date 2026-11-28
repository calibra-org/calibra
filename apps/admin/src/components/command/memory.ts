/**
 * What the command palette remembers on this device, per signed-in admin: the things opened lately
 * (newest first) and how often + how recently each command ran (frecency), which lifts it in the
 * ranking. A per-viewer convenience only — storage may be missing or full (private window), in which
 * case nothing is remembered and the palette behaves the same.
 */

/** An entity or command kept among the recents — enough to list it again without a request. */
export interface Remembered {
    kind: "page" | "action" | "product" | "order" | "customer";
    /** Stable id (`page:/orders`, `order:42`, …). */
    id: string;
    title: string;
    subtitle?: string;
}

export interface PaletteMemory {
    recent: Remembered[];
    /** Per command id: `[count, lastUsedAtMs]`. */
    uses: Record<string, [number, number]>;
}

const RECENT_MAX = 8;
const USES_MAX = 150;
/** Use counts halve every seven days without use. */
const HALF_LIFE_MS = 7 * 24 * 60 * 60 * 1000;
const EMPTY: PaletteMemory = { recent: [], uses: {} };

const storageKey = (userId: number | string) => `calibra.admin.palette:${userId}`;

export function readMemory(userId: number | string): PaletteMemory {
    try {
        const raw = localStorage.getItem(storageKey(userId));
        if (raw === null) return EMPTY;
        const parsed = JSON.parse(raw) as Partial<PaletteMemory>;
        return {
            recent: Array.isArray(parsed.recent) ? parsed.recent.slice(0, RECENT_MAX) : [],
            uses: parsed.uses !== null && typeof parsed.uses === "object" ? parsed.uses : {},
        };
    } catch {
        return EMPTY;
    }
}

function write(userId: number | string, memory: PaletteMemory): void {
    try {
        localStorage.setItem(storageKey(userId), JSON.stringify(memory));
    } catch {
        /** No storage, nothing remembered — the palette works the same. */
    }
}

/** Records that command `commandId` ran now, and (optionally) the thing it opened as most recent. */
export function rememberRun(
    userId: number | string,
    commandId: string,
    thing: Remembered | undefined,
    now = Date.now(),
): PaletteMemory {
    const memory = readMemory(userId);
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

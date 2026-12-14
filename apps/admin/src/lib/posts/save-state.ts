/**
 * The post editor's autosave state machine (blog spec §6.7), pure so every transition is unit
 * tested. `use-post-autosave.ts` owns the timers and the requests and feeds this reducer one event
 * at a time; the header's save pill reads the result.
 *
 * ```
 * idle ─change→ dirty ─start→ saving ─success→ saved ─change→ dirty …
 *                               │ change during the save → still saving, one follow-up queued
 *                               ├─failure(offline)→ offline (retried with backoff, and on `online`)
 *                               ├─failure(error)→ error («تلاش دوباره»)
 *                               └─failure(conflict)→ conflict (autosave stops until resolved)
 * ```
 */

export type SaveStatus = "idle" | "dirty" | "saving" | "saved" | "error" | "conflict" | "offline";

export interface SaveState {
    status: SaveStatus;
    /** When the server last stored the draft (ISO), or `null` when unknown. */
    savedAt: string | null;
    /** A change arrived while a save was in flight (or while in conflict): it still needs saving. */
    queued: boolean;
    /** Failed attempts in a row (drives the retry backoff); reset by a success. */
    attempt: number;
}

export type SaveFailure = "conflict" | "offline" | "error";

export type SaveEvent =
    | { type: "change" }
    | { type: "start" }
    | { type: "success"; savedAt: string | null }
    | { type: "failure"; kind: SaveFailure }
    /** The editor now holds the server's draft (load, conflict reload): nothing is unsaved. */
    | { type: "reset"; savedAt: string | null };

/** The quiet time after the last change before a save starts. */
export const AUTOSAVE_DEBOUNCE_MS = 1500;
/** While typing never pauses, a save still starts this long after the first unsaved change. */
export const AUTOSAVE_MAX_WAIT_MS = 10_000;
/** The crash buffer is written at most once per this window. */
export const CRASH_BUFFER_THROTTLE_MS = 1000;
/** How often the «ذخیره شد · ۲ دقیقه پیش» label refreshes. */
export const SAVED_LABEL_REFRESH_MS = 30_000;
/** The retry backoff after a failed save, in order; the last one repeats. */
export const RETRY_DELAYS_MS: readonly number[] = [2000, 5000, 15_000, 30_000];

export function initialSaveState(savedAt: string | null = null): SaveState {
    return { status: "idle", savedAt, queued: false, attempt: 0 };
}

export function saveReducer(state: SaveState, event: SaveEvent): SaveState {
    switch (event.type) {
        case "change":
            /** Every keystroke sends one: a change that changes nothing returns the same state, so the screen skips a render. */
            if (state.status === "saving" || state.status === "conflict")
                return state.queued ? state : { ...state, queued: true };
            if (state.status === "dirty" && !state.queued) return state;
            return { ...state, status: "dirty", queued: false };
        case "start":
            if (state.status === "conflict") return state;
            return { ...state, status: "saving", queued: false };
        case "success":
            return {
                status: state.queued ? "dirty" : "saved",
                savedAt: event.savedAt ?? state.savedAt,
                queued: false,
                attempt: 0,
            };
        case "failure":
            if (event.kind === "conflict") return { ...state, status: "conflict", queued: true };
            return { ...state, status: event.kind, queued: false, attempt: state.attempt + 1 };
        case "reset":
            return initialSaveState(event.savedAt);
    }
}

/** Whether something typed is not on the server yet (the leave guard and the publish flush read this). */
export function hasUnsavedWork(state: SaveState): boolean {
    if (state.queued) return true;
    return state.status === "dirty" || state.status === "saving" || state.status === "error" || state.status === "offline";
}

/** The wait before retry number `attempt` (1-based): 2 s, 5 s, 15 s, then 30 s for every later one. */
export function retryDelay(attempt: number): number {
    const index = Math.min(Math.max(attempt, 1), RETRY_DELAYS_MS.length) - 1;
    return RETRY_DELAYS_MS[index] ?? RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1]!;
}

/** The draft body and titles as the editor holds them: what a save sends and the crash buffer keeps. */
export interface DraftSnapshot {
    document: unknown;
    /** The editing language's title only (a missing language keeps its stored title). */
    title: { fa?: string | null; en?: string | null };
}

/** `value` with object keys sorted at every depth, so two equal trees stringify the same. */
function canonical(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(canonical);
    if (value !== null && typeof value === "object") {
        const out: Record<string, unknown> = {};
        for (const key of Object.keys(value).sort()) {
            const item = (value as Record<string, unknown>)[key];
            if (item !== undefined) out[key] = canonical(item);
        }
        return out;
    }
    return value;
}

/** Whether two drafts hold the same body and titles (key order and a missing vs empty English title ignored). */
export function sameDraft(a: DraftSnapshot, b: DraftSnapshot): boolean {
    if ((a.title.fa ?? "").trim() !== (b.title.fa ?? "").trim()) return false;
    if ((a.title.en ?? "").trim() !== (b.title.en ?? "").trim()) return false;
    return JSON.stringify(canonical(a.document)) === JSON.stringify(canonical(b.document));
}

/** The crash buffer's IndexedDB key for one post of one shop. */
export function crashBufferKey(shop: string, postId: number): string {
    return `raayti:post-draft:${shop}:${postId}`;
}

/** One crash buffer entry: the last unsaved state of a post on this device. */
export interface CrashBufferEntry extends DraftSnapshot {
    postId: number;
    /** The draft revision the edits were based on. */
    revision: number;
    /** When it was written (epoch ms). */
    at: number;
}

/** A stored value, if it is a well-formed crash buffer entry for `postId`. */
export function readCrashBuffer(value: unknown, postId: number): CrashBufferEntry | null {
    if (value === null || typeof value !== "object") return null;
    const entry = value as Partial<CrashBufferEntry>;
    if (entry.postId !== postId || typeof entry.revision !== "number" || typeof entry.at !== "number") return null;
    if (entry.document === null || typeof entry.document !== "object") return null;
    if (entry.title === null || typeof entry.title !== "object") return null;
    return entry as CrashBufferEntry;
}

/**
 * Whether a crash buffer entry should be offered back on load: it was based on the server's
 * revision or a later one (an older base means someone saved since, and the server copy wins) and
 * holds something the server's draft does not.
 */
export function offersRecovery(entry: CrashBufferEntry, server: DraftSnapshot & { revision: number }): boolean {
    return entry.revision >= server.revision && !sameDraft(entry, server);
}

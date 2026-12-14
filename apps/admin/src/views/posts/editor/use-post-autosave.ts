"use client";

import { del, get, set } from "idb-keyval";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import {
    AUTOSAVE_DEBOUNCE_MS,
    AUTOSAVE_MAX_WAIT_MS,
    CRASH_BUFFER_THROTTLE_MS,
    type CrashBufferEntry,
    type DraftSnapshot,
    hasUnsavedWork,
    initialSaveState,
    offersRecovery,
    readCrashBuffer,
    retryDelay,
    type SaveEvent,
    type SaveFailure,
    saveReducer,
    type SaveState,
} from "#/lib/posts/save-state";
import { ProxyError } from "#/lib/queries/api-client";

/** Where the crash buffer lives: IndexedDB through `idb-keyval` in the app, a map in tests. */
export interface CrashBufferStore {
    get: (key: string) => Promise<unknown>;
    set: (key: string, value: CrashBufferEntry) => Promise<void>;
    del: (key: string) => Promise<void>;
}

const IDB_STORE: CrashBufferStore = { get: (key) => get(key), set: (key, value) => set(key, value), del: (key) => del(key) };

/** What a draft save sends (`PUT posts/:id/draft`). */
export interface DraftSaveBody extends DraftSnapshot {
    base_revision: number;
}

/** The part of the save answer autosave needs. */
export interface DraftSaveResult {
    revision: number;
    saved_at: string | null;
}

/** Who moved the draft on, from a 409 `E_POST_STALE`. */
export interface DraftConflict {
    /** The server's current revision (an overwrite re-sends against it). */
    revision: number | null;
    name: string | null;
}

export interface UsePostAutosaveOptions {
    postId: number;
    /** `crashBufferKey(shop, postId)`. */
    storageKey: string;
    /** The draft revision the editor loaded. */
    revision: number;
    savedAt: string | null;
    /** The server's draft as loaded: a crash buffer equal to it is dropped instead of offered. */
    server: DraftSnapshot;
    /** Off for a trashed post (read-only). */
    enabled?: boolean;
    /** Reads the editor's current body and titles; called on a save and per crash buffer write, never per keystroke. */
    read: () => DraftSnapshot;
    save: (body: DraftSaveBody) => Promise<DraftSaveResult>;
    onSaved?: (result: DraftSaveResult) => void;
    /**
     * A save the server refused for good (a 4xx other than a stale revision, such as a 422 over a
     * cap): autosave waits for «تلاش دوباره», and the screen says why.
     */
    onRejected?: (error: unknown) => void;
    storage?: CrashBufferStore;
}

export interface PostAutosave {
    state: SaveState;
    /** The body or the title changed. */
    markDirty: () => void;
    /** Saves now whatever is unsaved; resolves `true` once the server holds it (publish, preview, leave). */
    flush: () => Promise<boolean>;
    /** «تلاش دوباره» on the error state. */
    retry: () => void;
    conflict: DraftConflict | null;
    /** «جایگزینی با نسخهٔ من»: re-sends this editor's draft against the server's revision. */
    overwrite: () => Promise<boolean>;
    /**
     * Another request against the draft's revision (publish, version restore) failed: a 409
     * `E_POST_STALE` puts autosave in its conflict state, exactly as a stale save would, and answers
     * `true`; any other error is left to the caller (`false`).
     */
    reportConflict: (error: unknown) => boolean;
    /**
     * The editor now shows the server's draft again (a conflict reload, a discard): `revision` is its
     * base. `keepLocal` first stores what the editor still holds in the crash buffer against that
     * revision, so the dropped edits are offered back on the next load.
     */
    resetTo: (revision: number, savedAt: string | null, options?: { keepLocal?: boolean }) => void;
    /** The current base revision (publish sends it). */
    revision: () => number;
    /** A crash buffer newer than the server's draft, offered back once on load. */
    recovery: CrashBufferEntry | null;
    dismissRecovery: () => void;
}

/** The kind of a failed save: a stale revision, no network, or anything else. */
export function classifySaveError(error: unknown): SaveFailure {
    if (error instanceof ProxyError) {
        if (error.status === 409 && staleInfo(error) !== null) return "conflict";
        if (error.status === 0) return "offline";
        return "error";
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) return "offline";
    return error instanceof TypeError ? "offline" : "error";
}

/** The 409 `E_POST_STALE` meta (`revision`, `updated_by_name`), or `null` for any other error. */
export function staleInfo(error: unknown): DraftConflict | null {
    if (!(error instanceof ProxyError)) return null;
    const errors = (error.body as { errors?: unknown } | undefined)?.errors;
    const first = Array.isArray(errors) ? (errors[0] as Record<string, unknown> | undefined) : undefined;
    if (first?.code !== "E_POST_STALE") return null;
    return {
        revision: typeof first.revision === "number" ? first.revision : null,
        name: typeof first.updated_by_name === "string" ? first.updated_by_name : null,
    };
}

/** A 4xx other than a conflict will fail the same way again: wait for the operator instead of retrying. */
function retriable(error: unknown): boolean {
    return !(error instanceof ProxyError && error.status >= 400 && error.status < 500);
}

/**
 * The post editor's autosave (blog spec §6.7, D6): the body and the title only, debounced
 * {@link AUTOSAVE_DEBOUNCE_MS} after the last change and at most {@link AUTOSAVE_MAX_WAIT_MS} after
 * the first unsaved one, one request in flight with one follow-up queued, flushed when the window
 * loses focus or the tab is hidden. Every change also lands in an IndexedDB crash buffer (at most
 * once a second), cleared once the server holds that content. A stale revision stops autosave
 * (`conflict`); a lost network retries with backoff (2, 5, 15, 30 s) and on `online`.
 *
 * Timers, requests and storage are the hook's; the transitions are `saveReducer`'s.
 */
export function usePostAutosave(options: UsePostAutosaveOptions): PostAutosave {
    const { postId, storageKey, enabled = true } = options;
    const optionsRef = useRef(options);
    const storageRef = useRef(options.storage ?? IDB_STORE);
    useLayoutEffect(() => {
        optionsRef.current = options;
        storageRef.current = options.storage ?? IDB_STORE;
    });

    const [state, setState] = useState<SaveState>(() => initialSaveState(options.savedAt));
    const stateRef = useRef(state);
    const apply = useCallback((event: SaveEvent) => {
        stateRef.current = saveReducer(stateRef.current, event);
        setState(stateRef.current);
    }, []);

    const revisionRef = useRef(options.revision);
    const [conflict, setConflict] = useState<DraftConflict | null>(null);
    const conflictRef = useRef<DraftConflict | null>(null);
    const [recovery, setRecovery] = useState<CrashBufferEntry | null>(null);
    /**
     * The offered entry lives under its own key until the operator restores or dismisses it, so
     * this session's own buffer writes and clears never touch it.
     */
    const recoveryKey = `${storageKey}:recovery`;
    const recoveryRef = useRef<CrashBufferEntry | null>(null);

    const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const maxWaitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const bufferTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const inFlight = useRef<Promise<void> | null>(null);
    /** The editor is gone: a failed final save is not retried (the crash buffer holds it). */
    const unmounted = useRef(false);
    const runRef = useRef<() => Promise<void>>(() => Promise.resolve());

    const clearSaveTimers = useCallback(() => {
        for (const timer of [debounceTimer, maxWaitTimer, retryTimer]) {
            if (timer.current !== null) clearTimeout(timer.current);
            timer.current = null;
        }
    }, []);

    const writeBuffer = useCallback(() => {
        bufferTimer.current = null;
        const snapshot = optionsRef.current.read();
        const entry: CrashBufferEntry = { ...snapshot, postId, revision: revisionRef.current, at: Date.now() };
        void storageRef.current.set(storageKey, entry).catch(() => undefined);
    }, [postId, storageKey]);

    const clearBuffer = useCallback(() => {
        if (bufferTimer.current !== null) clearTimeout(bufferTimer.current);
        bufferTimer.current = null;
        void storageRef.current.del(storageKey).catch(() => undefined);
    }, [storageKey]);

    const run = useCallback(async (): Promise<void> => {
        if (debounceTimer.current !== null) clearTimeout(debounceTimer.current);
        if (maxWaitTimer.current !== null) clearTimeout(maxWaitTimer.current);
        if (retryTimer.current !== null) clearTimeout(retryTimer.current);
        debounceTimer.current = null;
        maxWaitTimer.current = null;
        retryTimer.current = null;
        if (inFlight.current !== null) return inFlight.current;
        const status = stateRef.current.status;
        if (status === "conflict" || status === "idle" || status === "saved") return;

        const snapshot = optionsRef.current.read();
        apply({ type: "start" });
        const request = (async () => {
            try {
                const result = await optionsRef.current.save({ ...snapshot, base_revision: revisionRef.current });
                revisionRef.current = result.revision;
                apply({ type: "success", savedAt: result.saved_at });
                optionsRef.current.onSaved?.(result);
                if (stateRef.current.status === "saved") clearBuffer();
                else {
                    /** Edits made during the save: re-buffer them against the new base, or a later load would drop them as stale. */
                    if (bufferTimer.current !== null) clearTimeout(bufferTimer.current);
                    writeBuffer();
                }
                /** This session's own save moved the base on: the pending recovery stays offerable against it. */
                const pending = recoveryRef.current;
                if (pending !== null && pending.revision < result.revision) {
                    const moved = { ...pending, revision: result.revision };
                    recoveryRef.current = moved;
                    setRecovery(moved);
                    void storageRef.current.set(recoveryKey, moved).catch(() => undefined);
                }
            } catch (error) {
                const kind = classifySaveError(error);
                apply({ type: "failure", kind });
                if (kind === "conflict") {
                    conflictRef.current = staleInfo(error);
                    setConflict(conflictRef.current);
                } else if (kind === "offline" || retriable(error)) {
                    if (!unmounted.current) {
                        retryTimer.current = setTimeout(() => void runRef.current(), retryDelay(stateRef.current.attempt));
                    }
                } else {
                    optionsRef.current.onRejected?.(error);
                }
            }
        })();
        inFlight.current = request;
        await request;
        inFlight.current = null;
        /** Changes made during the save: their own timer may still be pending; if not, save them now. */
        if (stateRef.current.status === "dirty" && debounceTimer.current === null) await runRef.current();
    }, [apply, clearBuffer, writeBuffer, recoveryKey]);
    useLayoutEffect(() => {
        runRef.current = run;
    }, [run]);

    const markDirty = useCallback(() => {
        if (optionsRef.current.enabled === false) return;
        apply({ type: "change" });
        if (bufferTimer.current === null) bufferTimer.current = setTimeout(writeBuffer, CRASH_BUFFER_THROTTLE_MS);
        if (stateRef.current.status === "conflict") return;
        if (debounceTimer.current !== null) clearTimeout(debounceTimer.current);
        debounceTimer.current = setTimeout(() => {
            debounceTimer.current = null;
            void runRef.current();
        }, AUTOSAVE_DEBOUNCE_MS);
        if (maxWaitTimer.current === null) {
            maxWaitTimer.current = setTimeout(() => {
                maxWaitTimer.current = null;
                void runRef.current();
            }, AUTOSAVE_MAX_WAIT_MS);
        }
    }, [apply, writeBuffer]);

    const flush = useCallback(async (): Promise<boolean> => {
        if (inFlight.current !== null) await inFlight.current;
        if (hasUnsavedWork(stateRef.current) && stateRef.current.status !== "conflict") await run();
        const status = stateRef.current.status;
        return (status === "saved" || status === "idle") && !stateRef.current.queued;
    }, [run]);

    const retry = useCallback(() => {
        if (stateRef.current.status === "error" || stateRef.current.status === "offline") void run();
    }, [run]);

    const overwrite = useCallback(async (): Promise<boolean> => {
        const current = conflictRef.current;
        if (current === null || current.revision === null) return false;
        revisionRef.current = current.revision;
        conflictRef.current = null;
        setConflict(null);
        apply({ type: "reset", savedAt: stateRef.current.savedAt });
        apply({ type: "change" });
        await run();
        return stateRef.current.status === "saved" || stateRef.current.status === "dirty";
    }, [apply, run]);

    const reportConflict = useCallback(
        (error: unknown): boolean => {
            const info = staleInfo(error);
            if (info === null) return false;
            clearSaveTimers();
            apply({ type: "failure", kind: "conflict" });
            conflictRef.current = info;
            setConflict(info);
            return true;
        },
        [apply, clearSaveTimers],
    );

    const resetTo = useCallback(
        (revision: number, savedAt: string | null, { keepLocal = false }: { keepLocal?: boolean } = {}) => {
            clearSaveTimers();
            if (bufferTimer.current !== null) clearTimeout(bufferTimer.current);
            bufferTimer.current = null;
            if (keepLocal) {
                const entry: CrashBufferEntry = { ...optionsRef.current.read(), postId, revision, at: Date.now() };
                void storageRef.current.set(storageKey, entry).catch(() => undefined);
            }
            revisionRef.current = revision;
            conflictRef.current = null;
            setConflict(null);
            apply({ type: "reset", savedAt });
        },
        [apply, clearSaveTimers, postId, storageKey],
    );

    const dismissRecovery = useCallback(() => {
        recoveryRef.current = null;
        setRecovery(null);
        void storageRef.current.del(recoveryKey).catch(() => undefined);
    }, [recoveryKey]);

    /**
     * On load: offer a crash buffer that is newer than the server's draft, drop any other. A
     * recovery still waiting from an earlier visit comes first; otherwise the last session's buffer
     * moves under the recovery key, freeing the buffer key for this session.
     */
    useEffect(() => {
        let live = true;
        const { revision, server } = optionsRef.current;
        const store = storageRef.current;
        const offered = (value: unknown) => {
            const entry = readCrashBuffer(value, postId);
            return entry !== null && offersRecovery(entry, { ...server, revision }) ? entry : null;
        };
        const drop = (key: string) => void store.del(key).catch(() => undefined);
        void Promise.all([store.get(recoveryKey), store.get(storageKey)])
            .then(([waiting, last]) => {
                if (!live) return;
                const kept = offered(waiting);
                const fresh = offered(last);
                if (kept === null && waiting !== undefined) drop(recoveryKey);
                if (fresh === null && last !== undefined) drop(storageKey);
                const entry = kept ?? fresh;
                if (entry === null) return;
                if (kept === null) {
                    void store.set(recoveryKey, entry).catch(() => undefined);
                    drop(storageKey);
                }
                recoveryRef.current = entry;
                setRecovery(entry);
            })
            .catch(() => undefined);
        return () => {
            live = false;
        };
    }, [postId, storageKey, recoveryKey]);

    /** Leaving the window or hiding the tab saves at once; coming back online retries. */
    useEffect(() => {
        if (!enabled) return;
        const flushNow = () => {
            if (hasUnsavedWork(stateRef.current)) void runRef.current();
        };
        const onVisibility = () => {
            if (document.visibilityState === "hidden") flushNow();
        };
        const onOnline = () => {
            if (stateRef.current.status === "offline") void runRef.current();
        };
        window.addEventListener("blur", flushNow);
        window.addEventListener("online", onOnline);
        document.addEventListener("visibilitychange", onVisibility);
        return () => {
            window.removeEventListener("blur", flushNow);
            window.removeEventListener("online", onOnline);
            document.removeEventListener("visibilitychange", onVisibility);
        };
    }, [enabled]);

    /**
     * Unmounting with unsaved work (a leave the guard let through, a navigation in code): the last
     * edits go to the crash buffer at once and one final save starts. A layout cleanup, so it runs
     * before the editor below unmounts and `read` still sees its text.
     */
    useLayoutEffect(() => {
        unmounted.current = false;
        return () => {
            unmounted.current = true;
            clearSaveTimers();
            if (bufferTimer.current !== null) clearTimeout(bufferTimer.current);
            bufferTimer.current = null;
            if (optionsRef.current.enabled === false || !hasUnsavedWork(stateRef.current)) return;
            writeBuffer();
            if (stateRef.current.status !== "conflict") void runRef.current();
        };
    }, [clearSaveTimers, writeBuffer]);

    const revision = useCallback(() => revisionRef.current, []);

    return {
        state,
        markDirty,
        flush,
        retry,
        conflict,
        overwrite,
        reportConflict,
        resetTo,
        revision,
        recovery,
        dismissRecovery,
    };
}

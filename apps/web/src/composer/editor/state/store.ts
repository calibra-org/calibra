import {
    applyCommand,
    canApply,
    type Command,
    type ConstraintReason,
    type DesignDocument,
    type Issue,
    type TemplateManifest,
} from "@calibra/composer";

import type { ResolvedRefs } from "#/composer/runtime/types";

import type { EditorApi, EditorError } from "./api";
import { frameDelta, fullPatch, isEmptyPatch, share } from "./delta";
import type { FrameBridge } from "./frame-bridge";
import { emptyHistory, type History, record, redo as redoStep, undo as undoStep } from "./history";

/**
 * The editor's single store (no state library: `useSyncExternalStore` over a tiny emitter). Every
 * change goes through {@link EditorStore.dispatch} → the package's command → a new immutable document
 * + an undo snapshot → settle-then-persist autosave (300 ms after structural changes, 800 ms after
 * settings; one request in flight, later changes coalesce). The canvas follows each change at once
 * from a patch ({@link frameDelta}: order, visibility, texts); only a change the page cannot show
 * without the server (a new section, a data setting) re-renders the frame, once that change is
 * saved. It also owns the soft lock (acquire, 20 s heartbeat, takeover, release on page hide) and
 * publish.
 */

export type SaveState = "saved" | "dirty" | "saving" | "error";
export type Device = "mobile" | "desktop";

export interface LockState {
    held: boolean;
    /**
     * Who holds it when we don't (read-only). `mine` = the same person in another tab or device,
     * which the lock screen words as "you have this shop open elsewhere", not as someone else.
     */
    holder: { name: string; since: string; mine: boolean } | null;
    /** We had it and someone took it over. */
    lost: boolean;
}

export interface EditorState {
    manifest: TemplateManifest;
    template: string;
    doc: DesignDocument;
    refs: ResolvedRefs;
    /** The server's draft revision our next write is based on. */
    revision: number;
    page: string;
    device: Device;
    selection: string | null;
    hover: string | null;
    history: History;
    saveState: SaveState;
    warnings: Issue[];
    lock: LockState;
    publishing: boolean;
    hasUnpublished: boolean;
    publishedVersion: { id: number; number: number; published_at: string } | null;
    /**
     * A section to bring into view and flash once the frame has re-laid it out (after a move, an
     * insert or a duplicate): the server render can put it somewhere the optimistic order did not.
     * `seq` changes on every request.
     */
    reveal: { id: string; seq: number } | null;
    /** A one-off notice for the shell (stale reload, lock lost, publish done). */
    notice: { kind: "stale" | "lock_lost" | "published" | "error"; params?: Record<string, string | number> } | null;
}

export interface DraftPayload {
    template: string;
    document: DesignDocument;
    revision: number;
    refs: ResolvedRefs;
    warnings: Issue[];
    has_unpublished_changes: boolean;
    published_version: EditorState["publishedVersion"];
}

const STRUCTURAL_DELAY = 300;
const SETTING_DELAY = 800;
const HEARTBEAT_MS = 20_000;

export interface EditorStore {
    getState(): EditorState;
    subscribe(listener: () => void): () => void;
    /** Applies a command; returns the reason when it is not allowed (nothing changes then). */
    dispatch(command: Command, label: string, options?: { coalesceKey?: string }): ConstraintReason | null;
    can(command: Command): { ok: true } | { ok: false; reason: ConstraintReason };
    undo(): void;
    redo(): void;
    /** Selects a section; `scroll: false` when the click came from the canvas itself (it is already in view). */
    select(id: string | null, options?: { scroll?: boolean }): void;
    hover(id: string | null): void;
    /** Asks the canvas to scroll the section into view and flash it once its new position is known. */
    reveal(id: string): void;
    setPage(page: string): void;
    setDevice(device: Device): void;
    clearNotice(): void;
    /** Saves now (publish, Ctrl+S, page hide). */
    flush(): Promise<void>;
    publish(note?: string): Promise<boolean>;
    /** Publishes a copy of an old version (one-click rollback) and resets the draft to it. */
    restore(versionId: number): Promise<boolean>;
    /** Resets the draft to the published version (undoable through the local history). */
    discard(): Promise<boolean>;
    /** Re-reads the draft from the server (after a restore elsewhere, a stale write). */
    reload(): Promise<void>;
    acquireLock(): Promise<void>;
    takeOver(): Promise<void>;
    /** Stops timers and releases the lock (exit / page hide). */
    dispose(options?: { release?: boolean }): void;
    readonly api: EditorApi;
    readonly frame: FrameBridge;
}

export function createEditorStore(options: {
    manifest: TemplateManifest;
    draft: DraftPayload;
    page: string;
    api: EditorApi;
    frame: FrameBridge;
    /** The signed-in editor's user id (to tell "you, elsewhere" from someone else on the lock). */
    userId?: number | null;
}): EditorStore {
    const { manifest, api, frame } = options;
    let state: EditorState = {
        manifest,
        template: options.draft.template,
        doc: options.draft.document,
        refs: options.draft.refs,
        revision: options.draft.revision,
        page: options.page,
        device: "desktop",
        selection: null,
        hover: null,
        history: emptyHistory(),
        saveState: "saved",
        warnings: options.draft.warnings,
        lock: { held: false, holder: null, lost: false },
        publishing: false,
        hasUnpublished: options.draft.has_unpublished_changes,
        publishedVersion: options.draft.published_version,
        reveal: null,
        notice: null,
    };
    const listeners = new Set<() => void>();
    let saveTimer: ReturnType<typeof setTimeout> | null = null;
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    let inFlight: Promise<void> | null = null;
    let pending = false;
    let retryDelay = 1000;
    /** A change the frame cannot show from a patch is waiting for its save, then a server render. */
    let renderPending = false;

    const set = (patch: Partial<EditorState>) => {
        state = { ...state, ...patch };
        for (const listener of listeners) listener();
    };

    const writable = () => state.lock.held && !state.lock.lost;

    /** Shows a document change on the canvas: a patch now, a server render after the save when needed. */
    function showOnCanvas(previous: DesignDocument, next: DesignDocument) {
        const delta = frameDelta(previous, next, state.page, manifest);
        if (!isEmptyPatch(delta.patch)) frame.send({ kind: "patch", patch: delta.patch });
        if (delta.render) renderPending = true;
    }

    /** Re-renders the frame from the server (only once the draft there is current). */
    function renderFrame() {
        renderPending = false;
        frame.send({ kind: "refresh" });
    }

    /** One PUT of the current document; adopts the server's canonical document when nothing changed meanwhile. */
    async function saveOnce(): Promise<void> {
        const sent = state.doc;
        const wantsRender = renderPending;
        renderPending = false;
        set({ saveState: "saving" });
        const res = await api.request<{
            document: DesignDocument;
            revision: number;
            warnings: Issue[];
            has_unpublished_changes: boolean;
        }>("PUT", "design", { base_revision: state.revision, document: sent });
        if (res.ok) {
            retryDelay = 1000;
            const adopt = state.doc === sent;
            /** The server's canonical copy, sharing every part it did not change (no needless re-render). */
            const canonical = adopt ? share(state.doc, res.data.document) : state.doc;
            if (canonical !== state.doc) showOnCanvas(state.doc, canonical);
            set({
                revision: res.data.revision,
                doc: canonical,
                warnings: share(state.warnings, res.data.warnings),
                hasUnpublished: res.data.has_unpublished_changes,
                saveState: adopt && !pending ? "saved" : "dirty",
            });
            if (wantsRender || renderPending) {
                if (state.saveState === "saved") renderFrame();
                else renderPending = true;
            }
            return;
        }
        renderPending = renderPending || wantsRender;
        await handleWriteError(res.error, res.status);
    }

    async function handleWriteError(error: EditorError, status: number): Promise<void> {
        if (error.code === "E_COMPOSER_LOCK_LOST") {
            stopHeartbeat();
            set({
                lock: {
                    held: false,
                    lost: true,
                    holder: error.holder ? holderOf(error.holder) : null,
                },
                saveState: "dirty",
                notice: { kind: "lock_lost", params: { name: error.holder?.name ?? "" } },
            });
            return;
        }
        if (error.code === "E_COMPOSER_NO_LOCK") {
            await acquireLock();
            if (writable()) schedule(STRUCTURAL_DELAY);
            return;
        }
        if (error.code === "E_COMPOSER_STALE") {
            await reload();
            set({ notice: { kind: "stale" } });
            return;
        }
        if (status === 401 || status === 403) {
            set({ saveState: "error", notice: { kind: "error", params: { code: error.code } } });
            return;
        }
        set({ saveState: "error" });
        const delay = retryDelay;
        retryDelay = Math.min(retryDelay * 2, 30_000);
        schedule(delay);
    }

    async function runSave(): Promise<void> {
        if (!writable()) return;
        if (inFlight) {
            pending = true;
            return inFlight;
        }
        inFlight = saveOnce().finally(() => {
            inFlight = null;
        });
        await inFlight;
        if (pending) {
            pending = false;
            await runSave();
        }
    }

    function schedule(delay: number) {
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = setTimeout(() => {
            saveTimer = null;
            void runSave();
        }, delay);
    }

    async function reload(): Promise<void> {
        const res = await api.request<DraftPayload>("GET", "design");
        if (!res.ok) return;
        set({
            doc: res.data.document,
            revision: res.data.revision,
            refs: res.data.refs,
            warnings: res.data.warnings,
            hasUnpublished: res.data.has_unpublished_changes,
            publishedVersion: res.data.published_version,
            saveState: "saved",
        });
        renderFrame();
    }

    function stopHeartbeat() {
        if (heartbeat) clearInterval(heartbeat);
        heartbeat = null;
    }

    function startHeartbeat() {
        stopHeartbeat();
        heartbeat = setInterval(async () => {
            const res = await api.request<unknown>("POST", "lock/heartbeat", {});
            if (!res.ok && res.error.code === "E_COMPOSER_LOCK_LOST") await handleWriteError(res.error, res.status);
        }, HEARTBEAT_MS);
    }

    function holderOf(holder: { user_id: number; name: string; since: string }): NonNullable<LockState["holder"]> {
        return {
            name: holder.name,
            since: holder.since,
            mine: options.userId !== undefined && options.userId !== null && holder.user_id === options.userId,
        };
    }

    async function acquireLock(): Promise<void> {
        const res = await api.request<{ held_by_me: boolean }>("POST", "lock", {});
        if (res.ok) {
            set({ lock: { held: true, holder: null, lost: false } });
            startHeartbeat();
            return;
        }
        if (res.error.code === "E_COMPOSER_LOCKED") {
            set({
                lock: {
                    held: false,
                    lost: false,
                    holder: res.error.holder ? holderOf(res.error.holder) : null,
                },
            });
        }
    }

    function restore(entry: { doc: DesignDocument; selection: string | null }, history: History) {
        showOnCanvas(state.doc, entry.doc);
        set({ doc: entry.doc, selection: entry.selection, history, saveState: "dirty" });
        schedule(STRUCTURAL_DELAY);
    }

    /**
     * A freshly loaded frame rendered the last SAVED draft: give it the whole current view. A patch
     * it could not apply (a section it never rendered, an empty text) re-renders it, right away when
     * everything is saved, else after the save.
     */
    const offReady = frame.on("ready", () => frame.send({ kind: "patch", patch: fullPatch(state.doc, state.page, manifest) }));
    const offStale = frame.on("stale", () => {
        renderPending = true;
        if (state.saveState === "saved" && !inFlight && !saveTimer) renderFrame();
    });

    return {
        api,
        frame,
        getState: () => state,
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        can: (command) => canApply(state.doc, manifest, command),
        dispatch(command, label, opts = {}) {
            if (!writable()) return { key: "composer.reasons.read_only" };
            const result = applyCommand(state.doc, manifest, command);
            if (!result.ok) return result.reason;
            const history = record(
                state.history,
                { doc: state.doc, label, selection: state.selection },
                Date.now(),
                opts.coalesceKey,
            );
            showOnCanvas(state.doc, result.doc);
            set({ doc: result.doc, history, saveState: "dirty" });
            const structural =
                command.op === "move" ||
                command.op === "remove" ||
                command.op === "insert" ||
                command.op === "duplicate" ||
                command.op === "hide";
            schedule(structural ? STRUCTURAL_DELAY : SETTING_DELAY);
            return null;
        },
        undo() {
            if (!writable()) return;
            const step = undoStep(state.history, { doc: state.doc, label: "", selection: state.selection });
            if (step) restore(step.entry, step.history);
        },
        redo() {
            if (!writable()) return;
            const step = redoStep(state.history, { doc: state.doc, label: "", selection: state.selection });
            if (step) restore(step.entry, step.history);
        },
        reveal(id) {
            set({ reveal: { id, seq: (state.reveal?.seq ?? 0) + 1 } });
        },
        select(id, { scroll = true } = {}) {
            set({ selection: id });
            frame.send({ kind: "highlight", hover: state.hover, selected: id });
            if (id && scroll) frame.send({ kind: "scroll-to", id });
        },
        hover(id) {
            if (id === state.hover) return;
            set({ hover: id });
            frame.send({ kind: "highlight", hover: id, selected: state.selection });
        },
        setPage: (page) => set({ page, selection: null, hover: null }),
        setDevice(device) {
            set({ device });
            frame.send({ kind: "device", device });
        },
        clearNotice: () => set({ notice: null }),
        async flush() {
            if (saveTimer) {
                clearTimeout(saveTimer);
                saveTimer = null;
            }
            if (state.saveState === "dirty" || state.saveState === "error" || inFlight) await runSave();
        },
        async publish(note) {
            await this.flush();
            if (!writable() || state.saveState !== "saved") return false;
            set({ publishing: true });
            const res = await api.request<{ version: EditorState["publishedVersion"]; created: boolean }>("POST", "publish", {
                base_revision: state.revision,
                note: note ?? null,
            });
            if (res.ok) {
                set({
                    publishing: false,
                    hasUnpublished: false,
                    publishedVersion: res.data.version,
                    notice: { kind: "published", params: { number: res.data.version?.number ?? 0 } },
                });
                return true;
            }
            set({ publishing: false });
            await handleWriteError(res.error, res.status);
            return false;
        },
        async restore(versionId) {
            await this.flush();
            if (!writable()) return false;
            const res = await api.request<{
                version: EditorState["publishedVersion"];
                document: DesignDocument;
                revision: number;
            }>("POST", `versions/${versionId}/restore`, { base_revision: state.revision });
            if (!res.ok) {
                await handleWriteError(res.error, res.status);
                return false;
            }
            set({
                doc: res.data.document,
                revision: res.data.revision,
                publishedVersion: res.data.version,
                hasUnpublished: false,
                saveState: "saved",
                selection: null,
                notice: { kind: "published", params: { number: res.data.version?.number ?? 0 } },
            });
            renderFrame();
            return true;
        },
        async discard() {
            await this.flush();
            if (!writable()) return false;
            const res = await api.request<{
                document: DesignDocument;
                revision: number;
                warnings: Issue[];
                has_unpublished_changes: boolean;
            }>("POST", "design/discard", { base_revision: state.revision });
            if (!res.ok) {
                await handleWriteError(res.error, res.status);
                return false;
            }
            const history = record(state.history, { doc: state.doc, label: "discard", selection: state.selection }, Date.now());
            set({
                doc: res.data.document,
                revision: res.data.revision,
                warnings: res.data.warnings,
                hasUnpublished: res.data.has_unpublished_changes,
                history,
                saveState: "saved",
                selection: null,
            });
            renderFrame();
            return true;
        },
        reload,
        acquireLock,
        async takeOver() {
            const res = await api.request<unknown>("POST", "lock/takeover", {});
            if (!res.ok) return;
            /** Our unsaved step (if any) stays in the history: undo brings it back after the reload. */
            if (state.saveState !== "saved") {
                set({
                    history: record(state.history, { doc: state.doc, label: "unsaved", selection: state.selection }, Date.now()),
                });
            }
            set({ lock: { held: true, holder: null, lost: false } });
            startHeartbeat();
            await reload();
        },
        dispose({ release = true } = {}) {
            if (saveTimer) clearTimeout(saveTimer);
            offReady();
            offStale();
            stopHeartbeat();
            if (release && state.lock.held) api.beacon("DELETE", "lock");
        },
    };
}

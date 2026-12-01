import {
    applyCommand,
    canApply,
    type Command,
    type ConstraintReason,
    type DesignDocument,
    type Issue,
    type PageComposition,
    type PageDocument,
    type TemplateManifest,
} from "@calibra/composer";
import type { DesignTarget } from "@calibra/shared/composer-target";

import type { ResolvedRefs } from "#/composer/runtime/types";

import type { EditorApi, EditorError } from "./api";
import { frameDelta, fullPatch, isEmptyPatch, same, share } from "./delta";
import type { FrameBridge } from "./frame-bridge";
import { emptyHistory, type History, record, redo as redoStep, undo as undoStep } from "./history";
import {
    composeView,
    historyKey,
    type PageDraftPayload,
    type PageMeta,
    pageDocument,
    type PageTarget,
    reopenHistory,
    splitView,
    type StashedHistory,
    viewIssues,
    viewPageOf,
} from "./page-target";

/**
 * The editor's single store (no state library: `useSyncExternalStore` over a tiny emitter). Every
 * change goes through {@link EditorStore.dispatch} → the package's command → a new immutable document
 * + an undo snapshot → settle-then-persist autosave (300 ms after structural changes, 800 ms after
 * settings; one request in flight, later changes coalesce). The canvas follows each change at once
 * from a patch ({@link frameDelta}: order, visibility, texts); only a change the page cannot show
 * without the server (a new section, a data setting) re-renders the frame, once that change is
 * saved. It also owns the soft lock (acquire, 20 s heartbeat, takeover, release on page hide) and
 * publish.
 *
 * The open TARGET is a fixed page of the design or a merchant's content page (`page-target.ts`): on
 * a content page the document is the design with the page's body shown as `content`, and every save,
 * publish, discard and restore writes each part to its own endpoint with its own revision.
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

/** A content page in the switcher (`GET composer/pages`). */
export interface PageSummary {
    id: number;
    slug: string;
    title: { fa: string; en?: string };
    visible: boolean;
    display_status: PageMeta["display_status"];
    has_unpublished_changes: boolean;
    scheduled_publish_at: string | null;
    updated_at: string;
}

/** What a content page publish answers: done, refused with the reasons, or failed (the store already reacted). */
export type PagePublishOutcome = { ok: true; scheduled: boolean } | { ok: false; issues: Issue[]; code: string | null };

export interface EditorState {
    manifest: TemplateManifest;
    template: string;
    doc: DesignDocument;
    refs: ResolvedRefs;
    /** The server's DESIGN draft revision our next design write is based on. */
    revision: number;
    /** What is open: a fixed page of the design or a content page (`page:<id>`). */
    target: DesignTarget;
    /** The open content page (null on a fixed page). */
    pageTarget: PageTarget | null;
    /** The shop's content pages (the switcher), `null` until loaded. */
    pages: PageSummary[] | null;
    /** Whether the DESIGN (theme, footer, fixed pages) has unpublished changes, whatever is open. */
    designHasUnpublished: boolean;
    page: string;
    device: Device;
    selection: string | null;
    hover: string | null;
    history: History;
    saveState: SaveState;
    warnings: Issue[];
    lock: LockState;
    publishing: boolean;
    /** Whether what is OPEN has unpublished changes (the design, or the content page's body). */
    hasUnpublished: boolean;
    /** The open target's live version. */
    publishedVersion: { id: number; number: number; published_at: string } | null;
    /**
     * A section to bring into view and flash once the frame has re-laid it out (after a move, an
     * insert or a duplicate): the server render can put it somewhere the optimistic order did not.
     * `seq` changes on every request.
     */
    reveal: { id: string; seq: number } | null;
    /** A one-off notice for the shell (stale reload, lock lost, publish done). */
    notice: {
        kind: "stale" | "lock_lost" | "published" | "error" | "page_gone";
        params?: Record<string, string | number>;
    } | null;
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
    /** Opens a fixed page of the design. */
    setPage(page: string): void;
    /** Opens a fixed page or a content page: flushes, then swaps the document, the undo stack and the canvas. */
    openTarget(target: DesignTarget): Promise<boolean>;
    /** Re-reads the content page list (the switcher). */
    loadPages(): Promise<void>;
    /** Creates a content page from a preset and opens it. */
    createPage(input: {
        preset: string;
        title: { fa: string; en?: string | null };
    }): Promise<{ ok: true; id: number } | { ok: false; code: string }>;
    /** Publishes the open content page (optionally with the design's pending changes, or later). */
    publishPage(options: {
        note?: string;
        show?: boolean;
        withDesign?: boolean;
        publishAt?: string | null;
    }): Promise<PagePublishOutcome>;
    /** Cancels the open content page's scheduled publish. */
    cancelSchedule(): Promise<boolean>;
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
    /** The fixed page the store starts on (open a content page with `openTarget` once created). */
    page: string;
    api: EditorApi;
    frame: FrameBridge;
    /** The signed-in editor's user id (to tell "you, elsewhere" from someone else on the lock). */
    userId?: number | null;
}): EditorStore {
    const { manifest, api, frame } = options;
    const startPage = Object.hasOwn(manifest.pages, options.page) ? options.page : "home";
    /** The design as the server last acknowledged it (the view's design part once everything is saved). */
    let savedDesign: DesignDocument = splitView(options.draft.document).design;
    let designRefs: ResolvedRefs = options.draft.refs;
    let designWarnings: Issue[] = options.draft.warnings;
    let designPublished = options.draft.published_version;
    /** The open content page's body as the server last acknowledged it. */
    let savedPage: PageComposition | null = null;
    let pageWarnings: Issue[] = [];
    /** Undo stacks of the targets that are not open. */
    const stashes = new Map<string, StashedHistory>();
    let state: EditorState = {
        manifest,
        template: options.draft.template,
        doc: savedDesign,
        refs: designRefs,
        revision: options.draft.revision,
        target: { kind: "fixed", key: startPage as "home" },
        pageTarget: null,
        pages: null,
        designHasUnpublished: options.draft.has_unpublished_changes,
        page: startPage,
        device: "desktop",
        selection: null,
        hover: null,
        history: emptyHistory(),
        saveState: "saved",
        warnings: designWarnings,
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
    const pagePath = (rest: string) => `pages/${state.pageTarget!.id}/${rest}`;
    const pageOpen = () => state.pageTarget !== null && state.pageTarget.gone === null;

    /** Every warning of the view: the design's, then the open page's (paths mapped into the view). */
    const allWarnings = () => share(state.warnings, [...designWarnings, ...viewIssues(pageWarnings)]);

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

    /** The view of what the server holds now (both parts), keeping the current refs. */
    function savedView(): DesignDocument {
        return composeView(savedDesign, designRefs, savedPage ? { composition: savedPage, refs: designRefs } : null).doc;
    }

    /** One PUT of the design part, when it changed. `false` when the write failed (already handled). */
    async function saveDesignPart(design: DesignDocument): Promise<boolean> {
        if (same(design, savedDesign)) return true;
        const res = await api.request<{
            document: DesignDocument;
            revision: number;
            warnings: Issue[];
            has_unpublished_changes: boolean;
        }>("PUT", "design", { base_revision: state.revision, document: design });
        if (!res.ok) {
            await handleWriteError(res.error, res.status, "design");
            return false;
        }
        savedDesign = share(savedDesign, res.data.document);
        designWarnings = res.data.warnings;
        state = { ...state, revision: res.data.revision, designHasUnpublished: res.data.has_unpublished_changes };
        return true;
    }

    /** One PUT of the open content page's body, when it changed. */
    async function savePagePart(page: PageComposition | null): Promise<boolean> {
        const target = state.pageTarget;
        if (!target || target.gone !== null || page === null || same(page, savedPage)) return true;
        const res = await api.request<{
            document: PageDocument;
            revision: number;
            warnings: Issue[];
            has_unpublished_changes: boolean;
        }>("PUT", pagePath("design"), { base_revision: target.revision, document: pageDocument(target.template, page) });
        if (!res.ok) {
            await handleWriteError(res.error, res.status, "page");
            return false;
        }
        savedPage = share(savedPage, res.data.document.page);
        pageWarnings = res.data.warnings;
        state = {
            ...state,
            pageTarget: { ...target, revision: res.data.revision, hasUnpublished: res.data.has_unpublished_changes },
        };
        return true;
    }

    /**
     * Saves the current view: the design part, then the content page's body, each only when it
     * changed; adopts the server's canonical copy when nothing changed meanwhile.
     */
    async function saveOnce(): Promise<void> {
        const sent = state.doc;
        const wantsRender = renderPending;
        renderPending = false;
        set({ saveState: "saving" });
        const parts = splitView(sent);
        const ok = (await saveDesignPart(parts.design)) && (await savePagePart(parts.page));
        if (!ok) {
            renderPending = renderPending || wantsRender;
            return;
        }
        retryDelay = 1000;
        const adopt = state.doc === sent;
        /** The server's canonical copy, sharing every part it did not change (no needless re-render). */
        const canonical = adopt ? share(state.doc, savedView()) : state.doc;
        if (canonical !== state.doc) showOnCanvas(state.doc, canonical);
        set({
            doc: canonical,
            warnings: allWarnings(),
            hasUnpublished: state.pageTarget ? state.pageTarget.hasUnpublished : state.designHasUnpublished,
            saveState: adopt && !pending ? "saved" : "dirty",
        });
        if (wantsRender || renderPending) {
            if (state.saveState === "saved") renderFrame();
            else renderPending = true;
        }
    }

    /** The open page was trashed or deleted in the admin: its writes stop, the shell shows a blocking notice. */
    function pageGone(gone: "trashed" | "deleted") {
        if (!state.pageTarget) return;
        set({
            pageTarget: { ...state.pageTarget, gone },
            saveState: "error",
            notice: { kind: "page_gone", params: { gone, id: state.pageTarget.id } },
        });
    }

    async function handleWriteError(error: EditorError, status: number, part: "design" | "page" = "design"): Promise<void> {
        if (part === "page" && error.code === "E_PAGE_TRASHED") return pageGone("trashed");
        if (part === "page" && error.code === "E_PAGE_NOT_FOUND") return pageGone("deleted");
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

    /** Adopts a page draft from the server as the open page (open, reload, discard, restore). */
    function adoptPage(draft: PageDraftPayload, target: DesignTarget): void {
        const previous = state.pageTarget?.id === draft.page.id ? state.pageTarget : null;
        const pageTarget: PageTarget = {
            id: draft.page.id,
            template: draft.document.template,
            revision: draft.revision,
            meta: draft.page,
            hasUnpublished: draft.page.has_unpublished_changes,
            publishedVersionId: draft.published_version_id,
            refs: draft.refs,
            gone: previous?.gone ?? null,
        };
        savedPage = draft.document.page;
        pageWarnings = [];
        const view = composeView(savedDesign, designRefs, { composition: savedPage, refs: draft.refs });
        set({
            target,
            pageTarget,
            page: viewPageOf(target),
            doc: share(state.doc, view.doc),
            refs: view.refs,
            warnings: allWarnings(),
            hasUnpublished: pageTarget.hasUnpublished,
            publishedVersion:
                draft.published_version_id === null
                    ? null
                    : { id: draft.published_version_id, number: 0, published_at: draft.page.published_at ?? "" },
            saveState: "saved",
        });
    }

    async function reloadPage(): Promise<void> {
        if (!state.pageTarget) return;
        const res = await api.request<PageDraftPayload>("GET", pagePath("design"));
        if (!res.ok) {
            if (res.error.code === "E_PAGE_TRASHED") pageGone("trashed");
            else if (res.status === 404) pageGone("deleted");
            return;
        }
        adoptPage(res.data, state.target);
    }

    async function reload(): Promise<void> {
        const res = await api.request<DraftPayload>("GET", "design");
        if (!res.ok) return;
        savedDesign = splitView(res.data.document).design;
        designRefs = res.data.refs;
        designWarnings = res.data.warnings;
        designPublished = res.data.published_version;
        state = { ...state, revision: res.data.revision, designHasUnpublished: res.data.has_unpublished_changes };
        if (state.pageTarget) {
            await reloadPage();
        } else {
            set({
                doc: savedDesign,
                refs: designRefs,
                warnings: allWarnings(),
                hasUnpublished: res.data.has_unpublished_changes,
                publishedVersion: res.data.published_version,
                saveState: "saved",
            });
        }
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

    function restoreEntry(entry: { doc: DesignDocument; selection: string | null }, history: History) {
        showOnCanvas(state.doc, entry.doc);
        set({ doc: entry.doc, selection: entry.selection, history, saveState: "dirty" });
        schedule(STRUCTURAL_DELAY);
    }

    async function loadPages(): Promise<void> {
        if (!manifest.contentPage) return;
        const res = await api.request<PageSummary[]>("GET", "pages");
        if (res.ok) set({ pages: share(state.pages, res.data) });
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

    const store: EditorStore = {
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
            if (state.pageTarget?.gone) return { key: "composer.reasons.read_only" };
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
            if (step) restoreEntry(step.entry, step.history);
        },
        redo() {
            if (!writable()) return;
            const step = redoStep(state.history, { doc: state.doc, label: "", selection: state.selection });
            if (step) restoreEntry(step.entry, step.history);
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
        setPage(page) {
            if (!Object.hasOwn(manifest.pages, page)) return;
            if (state.target.kind === "fixed") {
                set({ page, target: { kind: "fixed", key: page as "home" }, selection: null, hover: null });
                return;
            }
            void store.openTarget({ kind: "fixed", key: page as "home" });
        },
        async openTarget(target) {
            const current = historyKey(state.target);
            const next = historyKey(target);
            if (current === next && target.kind === "page") return true;
            await store.flush();
            /**
             * Never leave unsaved work behind: a save still pending, or one that failed (a persistent
             * 422, offline) keeps the merchant here — switching would replace the document and drop
             * it. A page gone from under the editor is the exception: its writes are over.
             */
            const leavingGone = Boolean(state.pageTarget?.gone);
            if (state.saveState === "dirty" || state.saveState === "saving") return false;
            if (state.saveState === "error" && !leavingGone) {
                set({ notice: { kind: "error", params: { code: "E_UNSAVED_CHANGES" } } });
                return false;
            }
            const before = state.doc;
            let draft: PageDraftPayload | null = null;
            if (target.kind === "page") {
                const res = await api.request<PageDraftPayload>("GET", `pages/${target.id}/design`);
                if (!res.ok) {
                    set({ notice: { kind: "error", params: { code: res.error.code } } });
                    return false;
                }
                draft = res.data;
            }
            /** An edit made while the page loaded: save it first and let the merchant switch again. */
            if (state.doc !== before) {
                await store.flush();
                return false;
            }
            stashes.set(current, { history: state.history, design: savedDesign });
            const history = reopenHistory(stashes.get(next), target, savedDesign);
            stashes.delete(next);
            set({ selection: null, hover: null, history });
            if (draft) {
                adoptPage(draft, target);
            } else {
                savedPage = null;
                pageWarnings = [];
                set({
                    target,
                    pageTarget: null,
                    page: viewPageOf(target),
                    doc: share(state.doc, savedDesign),
                    refs: designRefs,
                    warnings: allWarnings(),
                    hasUnpublished: state.designHasUnpublished,
                    publishedVersion: designPublished,
                    saveState: state.saveState === "error" ? "saved" : state.saveState,
                });
            }
            return true;
        },
        loadPages,
        async createPage(input) {
            if (!writable()) return { ok: false, code: "E_COMPOSER_NO_LOCK" };
            const res = await api.request<PageSummary>("POST", "pages", input);
            if (!res.ok) return { ok: false, code: res.error.code };
            await loadPages();
            await store.openTarget({ kind: "page", id: res.data.id });
            return { ok: true, id: res.data.id };
        },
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
            if (state.pageTarget) {
                const outcome = await store.publishPage({ note, show: true });
                return outcome.ok;
            }
            await store.flush();
            if (!writable() || state.saveState !== "saved") return false;
            set({ publishing: true });
            const res = await api.request<{ version: EditorState["publishedVersion"]; created: boolean }>("POST", "publish", {
                base_revision: state.revision,
                note: note ?? null,
            });
            if (res.ok) {
                designPublished = res.data.version;
                set({
                    publishing: false,
                    hasUnpublished: false,
                    designHasUnpublished: false,
                    publishedVersion: res.data.version,
                    notice: { kind: "published", params: { number: res.data.version?.number ?? 0 } },
                });
                return true;
            }
            set({ publishing: false });
            await handleWriteError(res.error, res.status);
            return false;
        },
        async publishPage({ note, show, withDesign, publishAt }) {
            await store.flush();
            const target = state.pageTarget;
            if (!target || target.gone || !writable() || state.saveState !== "saved") {
                return { ok: false, issues: [], code: null };
            }
            set({ publishing: true });
            const res = await api.request<{
                page: PageSummary;
                version: { id: number; number: number; published_at: string } | null;
                design_version_id: number | null;
            }>("POST", pagePath("publish"), {
                base_revision: target.revision,
                note: note ?? null,
                ...(show === undefined ? {} : { show }),
                ...(withDesign ? { design_base_revision: state.revision } : {}),
                ...(publishAt ? { publish_at: publishAt } : {}),
            });
            if (!res.ok) {
                set({ publishing: false });
                const issues = (res.error.issues ?? []) as Issue[];
                if (res.error.code === "E_PAGE_NOT_PUBLISHABLE" || res.error.code === "E_PAGE_TITLE_REQUIRED") {
                    return { ok: false, issues, code: res.error.code };
                }
                await handleWriteError(res.error, res.status, "page");
                return { ok: false, issues: [], code: res.error.code };
            }
            const scheduled = Boolean(publishAt) && res.data.version === null;
            const meta = { ...target.meta, ...res.data.page };
            const pageTarget: PageTarget = {
                ...target,
                meta,
                hasUnpublished: res.data.page.has_unpublished_changes,
                publishedVersionId: res.data.version?.id ?? target.publishedVersionId,
            };
            if (res.data.design_version_id !== null) designHasUnpublished(false);
            set({
                publishing: false,
                pageTarget,
                hasUnpublished: pageTarget.hasUnpublished,
                publishedVersion: res.data.version ?? state.publishedVersion,
                notice: scheduled ? null : { kind: "published", params: { number: res.data.version?.number ?? 0 } },
            });
            void loadPages();
            return { ok: true, scheduled };
        },
        async cancelSchedule() {
            const target = state.pageTarget;
            if (!target || !writable()) return false;
            const res = await api.request<unknown>("DELETE", pagePath("schedule"));
            if (!res.ok) {
                await handleWriteError(res.error, res.status, "page");
                return false;
            }
            set({ pageTarget: { ...target, meta: { ...target.meta, scheduled_publish_at: null } } });
            void loadPages();
            return true;
        },
        async restore(versionId) {
            await store.flush();
            if (!writable()) return false;
            if (state.pageTarget) {
                const res = await api.request<PageDraftPayload>("POST", pagePath(`versions/${versionId}/restore`), {
                    base_revision: state.pageTarget.revision,
                });
                if (!res.ok) {
                    await handleWriteError(res.error, res.status, "page");
                    return false;
                }
                adoptPage(res.data, state.target);
                set({ selection: null, notice: { kind: "published", params: { number: 0 } } });
                void loadPages();
                renderFrame();
                return true;
            }
            const res = await api.request<{
                version: EditorState["publishedVersion"];
                document: DesignDocument;
                revision: number;
            }>("POST", `versions/${versionId}/restore`, { base_revision: state.revision });
            if (!res.ok) {
                await handleWriteError(res.error, res.status);
                return false;
            }
            savedDesign = res.data.document;
            designPublished = res.data.version;
            set({
                doc: res.data.document,
                revision: res.data.revision,
                publishedVersion: res.data.version,
                hasUnpublished: false,
                designHasUnpublished: false,
                saveState: "saved",
                selection: null,
                notice: { kind: "published", params: { number: res.data.version?.number ?? 0 } },
            });
            renderFrame();
            return true;
        },
        async discard() {
            await store.flush();
            if (!writable()) return false;
            const before = { doc: state.doc, label: "discard", selection: state.selection };
            if (state.pageTarget) {
                const res = await api.request<PageDraftPayload>("POST", pagePath("design/discard"), {
                    base_revision: state.pageTarget.revision,
                });
                if (!res.ok) {
                    await handleWriteError(res.error, res.status, "page");
                    return false;
                }
                const history = record(state.history, before, Date.now());
                adoptPage(res.data, state.target);
                set({ history, selection: null });
                renderFrame();
                return true;
            }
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
            const history = record(state.history, before, Date.now());
            savedDesign = res.data.document;
            designWarnings = res.data.warnings;
            set({
                doc: res.data.document,
                revision: res.data.revision,
                warnings: allWarnings(),
                hasUnpublished: res.data.has_unpublished_changes,
                designHasUnpublished: res.data.has_unpublished_changes,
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
            /**
             * Page hide with unsaved work: one last best-effort write of each changed part (the
             * design and the open content page), sent as beacons the browser finishes after unload.
             */
            if (writable() && state.saveState !== "saved" && !inFlight) {
                const parts = splitView(state.doc);
                if (!same(parts.design, savedDesign)) {
                    api.beacon("PUT", "design", { base_revision: state.revision, document: parts.design });
                }
                if (pageOpen() && parts.page && !same(parts.page, savedPage)) {
                    api.beacon("PUT", pagePath("design"), {
                        base_revision: state.pageTarget!.revision,
                        document: pageDocument(state.pageTarget!.template, parts.page),
                    });
                }
            }
            offReady();
            offStale();
            stopHeartbeat();
            if (release && state.lock.held) api.beacon("DELETE", "lock");
        },
    };

    /** Marks the design as published by a combined page + design publish. */
    function designHasUnpublished(value: boolean) {
        state = { ...state, designHasUnpublished: value };
    }

    return store;
}

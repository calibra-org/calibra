import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CrashBufferEntry, DraftSnapshot } from "#/lib/posts/save-state";
import { ProxyError } from "#/lib/queries/api-client";

import {
    type CrashBufferStore,
    type DraftSaveBody,
    type DraftSaveResult,
    type PostAutosave,
    type UsePostAutosaveOptions,
    usePostAutosave,
} from "./use-post-autosave";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const KEY = "raayti:post-draft:volta:7";
const RECOVERY_KEY = `${KEY}:recovery`;
const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
const SERVER: DraftSnapshot = { document: doc("server"), title: { fa: "عنوان" } };

function memoryStore(initial?: CrashBufferEntry): CrashBufferStore & { map: Map<string, CrashBufferEntry> } {
    const map = new Map<string, CrashBufferEntry>();
    if (initial !== undefined) map.set(KEY, initial);
    return {
        map,
        get: (key) => Promise.resolve(map.get(key)),
        set: (key, value) => {
            map.set(key, value);
            return Promise.resolve();
        },
        del: (key) => {
            map.delete(key);
            return Promise.resolve();
        },
    };
}

/** A save whose answers the test resolves one by one. */
function controlledSave() {
    const calls: Array<{ body: DraftSaveBody; resolve: (r: DraftSaveResult) => void; reject: (e: unknown) => void }> = [];
    const save = vi.fn(
        (body: DraftSaveBody) =>
            new Promise<DraftSaveResult>((resolve, reject) => {
                calls.push({ body, resolve, reject });
            }),
    );
    return { save, calls };
}

function mount(overrides: Partial<UsePostAutosaveOptions> & { save: UsePostAutosaveOptions["save"] }) {
    let text = "first";
    const handle: { current: PostAutosave | null } = { current: null };
    const options = (): UsePostAutosaveOptions => ({
        postId: 7,
        storageKey: KEY,
        revision: 3,
        savedAt: null,
        server: SERVER,
        read: () => ({ document: doc(text), title: { fa: "عنوان" } }),
        storage: memoryStore(),
        ...overrides,
    });
    const fixed = options();
    function Probe() {
        handle.current = usePostAutosave(fixed);
        return null;
    }
    const root = createRoot(document.createElement("div"));
    act(() => root.render(<Probe />));
    return {
        handle,
        type: (next: string) => {
            text = next;
            act(() => handle.current!.markDirty());
        },
        unmount: () => act(() => root.unmount()),
    };
}

async function flushPromises() {
    await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
    });
}

function stale(revision: number) {
    return new ProxyError("stale", 409, {
        errors: [{ code: "E_POST_STALE", message: "stale", revision, updated_by: 2, updated_by_name: "سارا" }],
    });
}

describe("usePostAutosave", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("debounces: one save 1.5 s after the last change, with the base revision and the latest content", async () => {
        const { save, calls } = controlledSave();
        const view = mount({ save });
        view.type("a");
        act(() => vi.advanceTimersByTime(1000));
        view.type("ab");
        act(() => vi.advanceTimersByTime(1000));
        expect(save).not.toHaveBeenCalled();
        expect(view.handle.current!.state.status).toBe("dirty");
        act(() => vi.advanceTimersByTime(500));
        expect(save).toHaveBeenCalledTimes(1);
        expect(calls[0]!.body).toMatchObject({ base_revision: 3, document: doc("ab") });
        expect(view.handle.current!.state.status).toBe("saving");
        calls[0]!.resolve({ revision: 4, saved_at: "2026-12-14T10:00:00Z" });
        await flushPromises();
        expect(view.handle.current!.state).toMatchObject({ status: "saved", savedAt: "2026-12-14T10:00:00Z" });
        expect(view.handle.current!.revision()).toBe(4);
        view.unmount();
    });

    it("saves at most 10 s after the first change while typing never pauses", async () => {
        const { save } = controlledSave();
        const view = mount({ save });
        for (let i = 0; i < 12; i++) {
            view.type(`t${i}`);
            act(() => vi.advanceTimersByTime(900));
        }
        expect(save).toHaveBeenCalledTimes(1);
        view.unmount();
    });

    it("queues one follow-up for changes made during a save, sent with the new revision", async () => {
        const { save, calls } = controlledSave();
        const view = mount({ save });
        view.type("a");
        act(() => vi.advanceTimersByTime(1500));
        view.type("ab");
        view.type("abc");
        act(() => vi.advanceTimersByTime(1500));
        expect(save).toHaveBeenCalledTimes(1);
        calls[0]!.resolve({ revision: 4, saved_at: null });
        await flushPromises();
        expect(save).toHaveBeenCalledTimes(2);
        expect(calls[1]!.body).toMatchObject({ base_revision: 4, document: doc("abc") });
        calls[1]!.resolve({ revision: 5, saved_at: null });
        await flushPromises();
        expect(view.handle.current!.state.status).toBe("saved");
        view.unmount();
    });

    it("stops on a 409 and overwrites against the server's revision", async () => {
        const { save, calls } = controlledSave();
        const view = mount({ save });
        view.type("mine");
        act(() => vi.advanceTimersByTime(1500));
        calls[0]!.reject(stale(9));
        await flushPromises();
        expect(view.handle.current!.state.status).toBe("conflict");
        expect(view.handle.current!.conflict).toEqual({ revision: 9, name: "سارا" });
        view.type("mine 2");
        act(() => vi.advanceTimersByTime(20_000));
        expect(save).toHaveBeenCalledTimes(1);

        let result: Promise<boolean> | undefined;
        act(() => {
            result = view.handle.current!.overwrite();
        });
        expect(calls[1]!.body).toMatchObject({ base_revision: 9, document: doc("mine 2") });
        calls[1]!.resolve({ revision: 10, saved_at: null });
        await flushPromises();
        await expect(result).resolves.toBe(true);
        expect(view.handle.current!.conflict).toBeNull();
        expect(view.handle.current!.state.status).toBe("saved");
        view.unmount();
    });

    it("a stale publish or restore puts a saved draft in conflict; other errors are the caller's", async () => {
        const { save, calls } = controlledSave();
        const view = mount({ save });
        view.type("mine");
        act(() => vi.advanceTimersByTime(1500));
        calls[0]!.resolve({ revision: 4, saved_at: null });
        await flushPromises();
        expect(view.handle.current!.state.status).toBe("saved");

        let handled = true;
        act(() => {
            handled = view.handle.current!.reportConflict(new ProxyError("nope", 422, { errors: [{ code: "E_POST_INVALID" }] }));
        });
        expect(handled).toBe(false);
        expect(view.handle.current!.state.status).toBe("saved");

        act(() => {
            handled = view.handle.current!.reportConflict(stale(6));
        });
        expect(handled).toBe(true);
        expect(view.handle.current!.state.status).toBe("conflict");
        expect(view.handle.current!.conflict).toEqual({ revision: 6, name: "سارا" });
        view.type("mine 2");
        act(() => vi.advanceTimersByTime(20_000));
        expect(save).toHaveBeenCalledTimes(1);

        let result: Promise<boolean> | undefined;
        act(() => {
            result = view.handle.current!.overwrite();
        });
        expect(calls[1]!.body).toMatchObject({ base_revision: 6, document: doc("mine 2") });
        calls[1]!.resolve({ revision: 7, saved_at: null });
        await flushPromises();
        await expect(result).resolves.toBe(true);
        view.unmount();
    });

    it("keeps the dropped edits in the crash buffer when a conflict reloads the server's copy", async () => {
        const { save, calls } = controlledSave();
        const storage = memoryStore();
        const view = mount({ save, storage });
        view.type("mine");
        act(() => vi.advanceTimersByTime(1500));
        calls[0]!.reject(stale(9));
        await flushPromises();
        expect(view.handle.current!.state.status).toBe("conflict");
        act(() => view.handle.current!.resetTo(9, "2026-12-14T11:00:00Z", { keepLocal: true }));
        await flushPromises();
        expect(view.handle.current!.state.status).toBe("idle");
        expect(view.handle.current!.revision()).toBe(9);
        expect(storage.map.get(KEY)).toMatchObject({ postId: 7, revision: 9, document: doc("mine") });
        act(() => vi.advanceTimersByTime(30_000));
        expect(save).toHaveBeenCalledTimes(1);
        view.unmount();
    });

    it("goes offline on a network error and retries with backoff", async () => {
        const { save, calls } = controlledSave();
        const onRejected = vi.fn();
        const view = mount({ save, onRejected });
        view.type("a");
        act(() => vi.advanceTimersByTime(1500));
        calls[0]!.reject(new TypeError("Failed to fetch"));
        await flushPromises();
        expect(view.handle.current!.state).toMatchObject({ status: "offline", attempt: 1 });
        act(() => vi.advanceTimersByTime(1999));
        expect(save).toHaveBeenCalledTimes(1);
        act(() => vi.advanceTimersByTime(1));
        expect(save).toHaveBeenCalledTimes(2);
        calls[1]!.reject(new TypeError("Failed to fetch"));
        await flushPromises();
        act(() => vi.advanceTimersByTime(4999));
        expect(save).toHaveBeenCalledTimes(2);
        act(() => vi.advanceTimersByTime(1));
        expect(save).toHaveBeenCalledTimes(3);
        calls[2]!.resolve({ revision: 4, saved_at: null });
        await flushPromises();
        expect(view.handle.current!.state).toMatchObject({ status: "saved", attempt: 0 });
        expect(onRejected).not.toHaveBeenCalled();
        view.unmount();
    });

    it("retries right away when the browser comes back online", async () => {
        const { save, calls } = controlledSave();
        const view = mount({ save });
        view.type("a");
        act(() => vi.advanceTimersByTime(1500));
        calls[0]!.reject(new TypeError("Failed to fetch"));
        await flushPromises();
        act(() => {
            window.dispatchEvent(new Event("online"));
        });
        expect(save).toHaveBeenCalledTimes(2);
        view.unmount();
    });

    it("waits for the operator after a refused (4xx) save, and reports why", async () => {
        const { save, calls } = controlledSave();
        const onRejected = vi.fn();
        const view = mount({ save, onRejected });
        view.type("a");
        act(() => vi.advanceTimersByTime(1500));
        calls[0]!.reject(new ProxyError("invalid", 422, { errors: [{ code: "E_POST_INVALID", message: "x" }] }));
        await flushPromises();
        expect(view.handle.current!.state.status).toBe("error");
        expect(onRejected).toHaveBeenCalledTimes(1);
        expect(onRejected.mock.calls[0]![0]).toBeInstanceOf(ProxyError);
        act(() => vi.advanceTimersByTime(60_000));
        expect(save).toHaveBeenCalledTimes(1);
        act(() => view.handle.current!.retry());
        expect(save).toHaveBeenCalledTimes(2);
        view.unmount();
    });

    it("flush saves at once and resolves once the server holds it", async () => {
        const { save, calls } = controlledSave();
        const view = mount({ save });
        view.type("a");
        let flushed: Promise<boolean> | undefined;
        act(() => {
            flushed = view.handle.current!.flush();
        });
        await flushPromises();
        expect(save).toHaveBeenCalledTimes(1);
        calls[0]!.resolve({ revision: 4, saved_at: null });
        await flushPromises();
        await expect(flushed).resolves.toBe(true);
        view.unmount();
    });

    it("saves the last edits on unmount (a route leave) and keeps them in the crash buffer until the server has them", async () => {
        const storage = memoryStore();
        const { save, calls } = controlledSave();
        const view = mount({ save, storage });
        view.type("left behind");
        view.unmount();
        expect(storage.map.get(KEY)).toMatchObject({ revision: 3, document: doc("left behind") });
        expect(save).toHaveBeenCalledTimes(1);
        expect(calls[0]!.body).toMatchObject({ base_revision: 3, document: doc("left behind") });
        calls[0]!.resolve({ revision: 4, saved_at: null });
        await flushPromises();
        expect(storage.map.has(KEY)).toBe(false);
    });

    it("does not retry a failed save after unmount (the crash buffer holds the edits)", async () => {
        const storage = memoryStore();
        const { save, calls } = controlledSave();
        const view = mount({ save, storage });
        view.type("offline");
        view.unmount();
        calls[0]!.reject(new TypeError("Failed to fetch"));
        await flushPromises();
        act(() => vi.advanceTimersByTime(60_000));
        expect(save).toHaveBeenCalledTimes(1);
        expect(storage.map.get(KEY)).toMatchObject({ document: doc("offline") });
    });

    it("writes the crash buffer at most once a second and clears it after a save", async () => {
        const storage = memoryStore();
        const { save, calls } = controlledSave();
        const view = mount({ save, storage });
        view.type("a");
        view.type("ab");
        act(() => vi.advanceTimersByTime(1000));
        expect(storage.map.get(KEY)).toMatchObject({ postId: 7, revision: 3, document: doc("ab") });
        act(() => vi.advanceTimersByTime(500));
        calls[0]!.resolve({ revision: 4, saved_at: null });
        await flushPromises();
        expect(storage.map.has(KEY)).toBe(false);
        view.unmount();
    });

    it("offers a newer crash buffer back on load and drops a stale one", async () => {
        const local: CrashBufferEntry = { postId: 7, revision: 3, at: 1, document: doc("unsaved"), title: { fa: "عنوان" } };
        const kept = memoryStore(local);
        const view = mount({ save: vi.fn(), storage: kept });
        await flushPromises();
        expect(view.handle.current!.recovery).toEqual(local);
        act(() => view.handle.current!.dismissRecovery());
        expect(view.handle.current!.recovery).toBeNull();
        expect(kept.map.has(KEY)).toBe(false);
        expect(kept.map.has(RECOVERY_KEY)).toBe(false);
        view.unmount();

        const old = memoryStore({ ...local, revision: 2 });
        const second = mount({ save: vi.fn(), storage: old });
        await flushPromises();
        expect(second.handle.current!.recovery).toBeNull();
        expect(old.map.has(KEY)).toBe(false);
        second.unmount();
    });
    it("keeps an offered recovery through this session's typing and saves, until restored or dismissed", async () => {
        const local: CrashBufferEntry = { postId: 7, revision: 3, at: 1, document: doc("unsaved"), title: { fa: "عنوان" } };
        const storage = memoryStore(local);
        const { save, calls } = controlledSave();
        const view = mount({ save, storage });
        await flushPromises();
        expect(view.handle.current!.recovery).toEqual(local);
        expect(storage.map.get(RECOVERY_KEY)).toEqual(local);

        view.type("new session");
        act(() => vi.advanceTimersByTime(1500));
        expect(storage.map.get(KEY)).toMatchObject({ document: doc("new session") });
        calls[0]!.resolve({ revision: 4, saved_at: null });
        await flushPromises();
        expect(storage.map.has(KEY)).toBe(false);
        expect(storage.map.get(RECOVERY_KEY)).toMatchObject({ document: doc("unsaved"), revision: 4 });
        view.unmount();

        /** A reload before the operator chose: the recovery is offered again against the saved revision. */
        const again = mount({ save: vi.fn(), storage, revision: 4 });
        await flushPromises();
        expect(again.handle.current!.recovery).toMatchObject({ document: doc("unsaved") });
        again.type("more");
        act(() => vi.advanceTimersByTime(1000));
        act(() => again.handle.current!.dismissRecovery());
        expect(storage.map.has(RECOVERY_KEY)).toBe(false);
        expect(storage.map.get(KEY)).toMatchObject({ document: doc("more") });
        again.unmount();
    });

    it("re-buffers edits made during a save against the revision that save produced", async () => {
        const storage = memoryStore();
        const { save, calls } = controlledSave();
        const view = mount({ save, storage });
        view.type("a");
        act(() => vi.advanceTimersByTime(1500));
        view.type("ab");
        act(() => vi.advanceTimersByTime(1000));
        expect(storage.map.get(KEY)).toMatchObject({ revision: 3, document: doc("ab") });
        calls[0]!.resolve({ revision: 4, saved_at: null });
        await flushPromises();
        expect(view.handle.current!.state.status).not.toBe("saved");
        expect(storage.map.get(KEY)).toMatchObject({ revision: 4, document: doc("ab") });
        view.unmount();
    });
});

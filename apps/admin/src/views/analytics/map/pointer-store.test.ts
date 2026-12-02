import { describe, expect, it, vi } from "vitest";

import { createPointerStore } from "./pointer-store";

function manualFrames() {
    const queue = new Map<number, () => void>();
    let next = 1;
    return {
        request: vi.fn((callback: () => void) => {
            const handle = next++;
            queue.set(handle, callback);
            return handle;
        }),
        cancel: vi.fn((handle: number) => {
            queue.delete(handle);
        }),
        tick() {
            const callbacks = [...queue.values()];
            queue.clear();
            for (const callback of callbacks) callback();
        },
        get pending() {
            return queue.size;
        },
    };
}

describe("createPointerStore", () => {
    it("starts empty and commits nothing until a frame runs", () => {
        const frames = manualFrames();
        const store = createPointerStore(frames);
        store.set(10, 20);
        expect(store.get()).toBeNull();
        frames.tick();
        expect(store.get()).toEqual({ x: 10, y: 20 });
    });

    it("coalesces many moves into one frame with the newest position", () => {
        const frames = manualFrames();
        const store = createPointerStore(frames);
        const listener = vi.fn();
        store.subscribe(listener);
        store.set(1, 1);
        store.set(2, 2);
        store.set(3, 4);
        expect(frames.request).toHaveBeenCalledTimes(1);
        frames.tick();
        expect(listener).toHaveBeenCalledTimes(1);
        expect(store.get()).toEqual({ x: 3, y: 4 });
    });

    it("schedules a fresh frame for moves after a flush", () => {
        const frames = manualFrames();
        const store = createPointerStore(frames);
        const listener = vi.fn();
        store.subscribe(listener);
        store.set(1, 1);
        frames.tick();
        store.set(5, 6);
        expect(frames.request).toHaveBeenCalledTimes(2);
        frames.tick();
        expect(listener).toHaveBeenCalledTimes(2);
        expect(store.get()).toEqual({ x: 5, y: 6 });
    });

    it("gives each flush a new snapshot object so subscribers see a change", () => {
        const frames = manualFrames();
        const store = createPointerStore(frames);
        store.set(1, 1);
        frames.tick();
        const first = store.get();
        store.set(1, 1);
        frames.tick();
        expect(store.get()).not.toBe(first);
        expect(store.get()).toEqual(first);
    });

    it("stops notifying an unsubscribed listener", () => {
        const frames = manualFrames();
        const store = createPointerStore(frames);
        const listener = vi.fn();
        const unsubscribe = store.subscribe(listener);
        unsubscribe();
        store.set(1, 1);
        frames.tick();
        expect(listener).not.toHaveBeenCalled();
    });

    it("cancels the queued frame on dispose", () => {
        const frames = manualFrames();
        const store = createPointerStore(frames);
        const listener = vi.fn();
        store.subscribe(listener);
        store.set(1, 1);
        store.dispose();
        expect(frames.cancel).toHaveBeenCalledTimes(1);
        expect(frames.pending).toBe(0);
        frames.tick();
        expect(listener).not.toHaveBeenCalled();
        expect(store.get()).toBeNull();
    });
});

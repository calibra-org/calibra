import { describe, expect, it, vi } from "vitest";

import {
    STALE_ACTION_RELOAD_KEY,
    STALE_ACTION_RELOAD_WINDOW_MS,
    isStaleActionError,
    reloadOnceIfStaleAction,
} from "./stale-action";

/** What Next 16's client router throws when the server answers `x-nextjs-action-not-found: 1`. */
function staleActionError() {
    const error = new Error('Server Action "abc" was not found on the server.');
    error.name = "UnrecognizedActionError";
    return error;
}

function memoryStorage(initial: Record<string, string> = {}) {
    const data = new Map(Object.entries(initial));
    return {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => void data.set(key, value),
        data,
    };
}

describe("isStaleActionError", () => {
    it.each([
        ["Next's unrecognized action error", staleActionError(), true],
        ["a plain error", new Error("boom"), false],
        ["a non-error value", { name: "UnrecognizedActionError" }, false],
        ["undefined", undefined, false],
    ])("%s → %s", (_label, error, expected) => {
        expect(isStaleActionError(error)).toBe(expected);
    });
});

describe("reloadOnceIfStaleAction", () => {
    const now = 1_000_000;

    it("reloads once for a stale action and records when", () => {
        const storage = memoryStorage();
        const reload = vi.fn();
        expect(reloadOnceIfStaleAction(staleActionError(), () => storage, reload, now)).toBe(true);
        expect(reload).toHaveBeenCalledTimes(1);
        expect(storage.data.get(STALE_ACTION_RELOAD_KEY)).toBe(String(now));
    });

    it("does not reload for any other error", () => {
        const storage = memoryStorage();
        const reload = vi.fn();
        expect(reloadOnceIfStaleAction(new Error("boom"), () => storage, reload, now)).toBe(false);
        expect(reload).not.toHaveBeenCalled();
        expect(storage.data.size).toBe(0);
    });

    it("leaves the error page when it already reloaded within the window", () => {
        const storage = memoryStorage({ [STALE_ACTION_RELOAD_KEY]: String(now - STALE_ACTION_RELOAD_WINDOW_MS + 1) });
        const reload = vi.fn();
        expect(reloadOnceIfStaleAction(staleActionError(), () => storage, reload, now)).toBe(false);
        expect(reload).not.toHaveBeenCalled();
    });

    it("reloads again once the window has passed", () => {
        const storage = memoryStorage({ [STALE_ACTION_RELOAD_KEY]: String(now - STALE_ACTION_RELOAD_WINDOW_MS) });
        const reload = vi.fn();
        expect(reloadOnceIfStaleAction(staleActionError(), () => storage, reload, now)).toBe(true);
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it("does not reload without sessionStorage or when it throws", () => {
        const reload = vi.fn();
        expect(reloadOnceIfStaleAction(staleActionError(), () => undefined, reload, now)).toBe(false);
        const throwing = {
            getItem: () => {
                throw new Error("SecurityError");
            },
            setItem: () => undefined,
        };
        expect(reloadOnceIfStaleAction(staleActionError(), () => throwing, reload, now)).toBe(false);
        const blocked = () => {
            throw new Error("SecurityError");
        };
        expect(reloadOnceIfStaleAction(staleActionError(), blocked, reload, now)).toBe(false);
        expect(reload).not.toHaveBeenCalled();
    });
});

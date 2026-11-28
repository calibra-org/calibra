import { describe, expect, it, vi } from "vitest";

import { IDLE_FALLBACK_MS, IDLE_TIMEOUT_MS, type IdleHost, scheduleIdle } from "./schedule-idle";

function timerHost() {
    return { setTimeout: vi.fn((_callback: () => void, _ms: number) => 7), clearTimeout: vi.fn((_handle: number) => undefined) };
}

describe("scheduleIdle", () => {
    it("uses requestIdleCallback with the timeout cap when the browser has it", () => {
        const callback = vi.fn();
        const host = {
            ...timerHost(),
            requestIdleCallback: vi.fn((_callback: () => void, _options?: { timeout: number }) => 42),
            cancelIdleCallback: vi.fn((_handle: number) => undefined),
        };
        const cancel = scheduleIdle(callback, host);
        expect(host.requestIdleCallback).toHaveBeenCalledWith(callback, { timeout: IDLE_TIMEOUT_MS });
        expect(host.setTimeout).not.toHaveBeenCalled();
        cancel();
        expect(host.cancelIdleCallback).toHaveBeenCalledWith(42);
    });

    it("falls back to a timer where requestIdleCallback is missing", () => {
        const callback = vi.fn();
        const host = timerHost();
        const cancel = scheduleIdle(callback, host);
        expect(host.setTimeout).toHaveBeenCalledWith(callback, IDLE_FALLBACK_MS);
        cancel();
        expect(host.clearTimeout).toHaveBeenCalledWith(7);
    });

    it("runs the callback once the idle period arrives", () => {
        vi.useFakeTimers();
        try {
            const callback = vi.fn();
            scheduleIdle(callback, globalThis as unknown as IdleHost);
            expect(callback).not.toHaveBeenCalled();
            vi.advanceTimersByTime(IDLE_TIMEOUT_MS);
            expect(callback).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });
});

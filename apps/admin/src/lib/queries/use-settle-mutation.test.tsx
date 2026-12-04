import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type SettleMutationReturn, useSettleMutation } from "./use-settle-mutation";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * A switch inside a sheet autosaves through the settle window; closing the sheet inside that window
 * unmounts the form. With `flushOnUnmount` the flip is still sent (the headline sheet's price-band
 * switch); without it the host decides, and nothing is sent.
 */
function mount(flushOnUnmount: boolean, mutate: (value: boolean) => Promise<unknown>) {
    const handle: { current: SettleMutationReturn<boolean> | null } = { current: null };
    function Probe() {
        handle.current = useSettleMutation<boolean, unknown>({ committedValue: true, mutate, flushOnUnmount });
        return null;
    }
    const container = document.createElement("div");
    const root = createRoot(container);
    act(() => root.render(<Probe />));
    return { handle, unmount: () => act(() => root.unmount()) };
}

describe("useSettleMutation flushOnUnmount", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("sends a still-debouncing flip when the host unmounts inside the quiet window", () => {
        const mutate = vi.fn(() => Promise.resolve(undefined));
        const { handle, unmount } = mount(true, mutate);
        act(() => handle.current!.setPending(false));
        unmount();
        expect(mutate).toHaveBeenCalledWith(false);
        vi.runAllTimers();
        expect(mutate).toHaveBeenCalledTimes(1);
    });

    it("a flip back to the committed value sends nothing, even on unmount", () => {
        const mutate = vi.fn(() => Promise.resolve(undefined));
        const { handle, unmount } = mount(true, mutate);
        act(() => handle.current!.setPending(false));
        act(() => handle.current!.setPending(true));
        unmount();
        expect(mutate).not.toHaveBeenCalled();
    });

    it("off by default: an unmount inside the window drops the edit", () => {
        const mutate = vi.fn(() => Promise.resolve(undefined));
        const { handle, unmount } = mount(false, mutate);
        act(() => handle.current!.setPending(false));
        unmount();
        vi.runAllTimers();
        expect(mutate).not.toHaveBeenCalled();
    });
});

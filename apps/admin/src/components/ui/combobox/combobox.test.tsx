import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Combobox } from "./combobox";
import type { ComboboxOption } from "./combobox.types";

declare global {
    var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const labels = { placeholder: "Pick a product", search: "Search products", empty: "Nothing found" };

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
});

/** A search whose promise the test settles by hand, so the in-flight state can be inspected. */
function deferredSearch() {
    const pending: Array<(options: ComboboxOption[]) => void> = [];
    const onSearch = vi.fn(
        () =>
            new Promise<ComboboxOption[]>((resolve) => {
                pending.push(resolve);
            }),
    );
    return { onSearch, resolveLatest: (options: ComboboxOption[]) => pending.at(-1)?.(options) };
}

function openPicker(onSearch: (query: string) => Promise<ComboboxOption[]>) {
    act(() => {
        root.render(<Combobox value={null} onValueChange={() => undefined} onSearch={onSearch} labels={labels} />);
    });
    const trigger = container.querySelector("button");
    if (trigger === null) throw new Error("trigger not rendered");
    act(() => {
        trigger.click();
    });
}

const spinner = () => document.body.querySelector<SVGElement>('[data-slot="spinner"]');

describe("Combobox loading state", () => {
    it("renders the Spinner component at the search-icon size while a search is in flight", async () => {
        const { onSearch } = deferredSearch();
        openPicker(onSearch);
        await act(async () => {
            vi.advanceTimersByTime(300);
        });

        expect(onSearch).toHaveBeenCalledWith("");
        const el = spinner();
        expect(el).not.toBeNull();
        expect(el?.classList.contains("size-3.5")).toBe(true);
        expect(el?.classList.contains("animate-spin")).toBe(true);
        expect(el?.getAttribute("aria-hidden")).toBe("true");
        expect(document.body.textContent).not.toContain(labels.empty);
    });

    it("hides the spinner and shows the empty state only once the search settles", async () => {
        const { onSearch, resolveLatest } = deferredSearch();
        openPicker(onSearch);

        /** Inside the debounce window: pending already, but no "nothing found" flash. */
        expect(spinner()).not.toBeNull();
        expect(document.body.textContent).not.toContain(labels.empty);

        await act(async () => {
            vi.advanceTimersByTime(300);
        });
        await act(async () => {
            resolveLatest([]);
        });

        expect(spinner()).toBeNull();
        expect(document.body.textContent).toContain(labels.empty);
    });
});

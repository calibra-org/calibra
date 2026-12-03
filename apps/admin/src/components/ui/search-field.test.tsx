import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SearchField } from "./search-field";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Types into a React-controlled input the way a user would. */
function type(input: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
        setter.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

describe("SearchField", () => {
    let container: HTMLDivElement;
    beforeEach(() => {
        vi.useFakeTimers();
        container = document.createElement("div");
        document.body.append(container);
    });
    afterEach(() => {
        vi.useRealTimers();
        container.remove();
    });

    it("never lets a late echo of an older query overwrite what is being typed", () => {
        let setOutside: (next: string) => void = () => {};
        const committed: string[] = [];
        function Host() {
            const [q, setQ] = useState("");
            setOutside = setQ;
            return <SearchField value={q} onValueChange={(next) => committed.push(next)} placeholder="search" />;
        }
        const root = createRoot(container);
        act(() => root.render(<Host />));
        const input = container.querySelector("input")!;

        type(input, "abc");
        act(() => vi.advanceTimersByTime(300));
        expect(committed).toEqual(["abc"]);

        /** The user keeps typing while the URL round-trip of "abc" is still in flight… */
        type(input, "abcde");
        /** …and the echo lands late. */
        act(() => setOutside("abc"));
        expect(input.value).toBe("abcde");

        act(() => vi.advanceTimersByTime(300));
        expect(committed).toEqual(["abc", "abcde"]);
        act(() => root.unmount());
    });

    it("adopts a real outside change (cleared filters)", () => {
        let setOutside: (next: string) => void = () => {};
        function Host() {
            const [q, setQ] = useState("shoes");
            setOutside = setQ;
            return <SearchField value={q} onValueChange={setQ} placeholder="search" />;
        }
        const root = createRoot(container);
        act(() => root.render(<Host />));
        const input = container.querySelector("input")!;
        expect(input.value).toBe("shoes");
        act(() => setOutside(""));
        expect(input.value).toBe("");
        act(() => root.unmount());
    });

    it("commits at once on Enter", () => {
        const committed: string[] = [];
        const root = createRoot(container);
        act(() => root.render(<SearchField value="" onValueChange={(next) => committed.push(next)} placeholder="search" />));
        const input = container.querySelector("input")!;
        type(input, "tv");
        act(() => {
            input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        });
        expect(committed).toEqual(["tv"]);
        act(() => root.unmount());
    });
});

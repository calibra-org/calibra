import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { type CountTab, CountTabs } from "./CountTabs";

/** React only flushes `act` batches synchronously when this flag is set. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** jsdom ships no `ResizeObserver`; the scrollable tab list only needs it to exist. */
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};

type Key = "any" | "pending" | "completed";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

function render(counts: Partial<Record<Key, number>> | undefined, value: Key = "any") {
    const tabs: CountTab<Key>[] = (["any", "pending", "completed"] as const).map((key) => ({
        key,
        label: key,
        count: counts?.[key],
    }));
    act(() => root.render(<CountTabs tabs={tabs} value={value} onChange={() => {}} locale="en" aria-label="Orders" />));
}

function triggers() {
    return Array.from(container.querySelectorAll<HTMLElement>("[data-slot=tabs-trigger]"));
}

function slots() {
    return triggers().map((trigger) => trigger.querySelector<HTMLElement>("[data-slot=tab-count]"));
}

/**
 * Classes that change a box's size: font weight/size, padding, margin, height, width, gap, leading,
 * border width. Colour, background and shadow utilities are excluded — those may differ by state.
 */
const LAYOUT_CLASS =
    /^(font-(?!sans|mono)|p[xytrbse]?-|m[xytrbse]?-|-m[xytrbse]?-|h-|w-|min-w-|max-w-|gap-|leading-|tracking-|text-(xs|sm|base|lg|\[)|border(-[0-9]|$))/;

function layoutClasses(element: Element | null): string[] {
    return (element?.className ?? "")
        .split(/\s+/)
        .filter((token) => LAYOUT_CLASS.test(token.replace(/^[a-z-[\]&_:]+:/, "")))
        .sort();
}

describe("CountTabs", () => {
    it("renders a placeholder count slot for every tab before counts are known", () => {
        render(undefined);
        expect(triggers()).toHaveLength(3);
        for (const slot of slots()) {
            expect(slot).not.toBeNull();
            expect(slot?.dataset.state).toBe("pending");
            expect(slot?.textContent).toBe("(–)");
        }
    });

    it("keeps the last known counts when the counts go undefined", () => {
        render({ any: 12, pending: 3, completed: 0 });
        expect(slots().map((slot) => slot?.textContent)).toEqual(["(12)", "(3)", "(0)"]);

        render(undefined, "pending");
        expect(slots().map((slot) => slot?.dataset.state)).toEqual(["ready", "ready", "ready"]);
        expect(slots().map((slot) => slot?.textContent)).toEqual(["(12)", "(3)", "(0)"]);

        render({ any: 13, pending: 4 }, "pending");
        expect(slots().map((slot) => slot?.textContent)).toEqual(["(13)", "(4)", "(0)"]);
    });

    it("gives active and inactive tabs (and their count slots) identical layout classes", () => {
        for (const value of ["any", "pending", "completed"] as const) {
            render({ any: 12, pending: 3, completed: 0 }, value);
            const active = triggers().find((trigger) => trigger.getAttribute("aria-selected") === "true");
            expect(active?.textContent).toContain(value);
            const [first, ...rest] = triggers().map(layoutClasses);
            for (const other of rest) expect(other).toEqual(first);
            const [firstSlot, ...restSlots] = slots().map(layoutClasses);
            for (const other of restSlots) expect(other).toEqual(firstSlot);
        }
        render(undefined);
        const pending = slots().map(layoutClasses);
        render({ any: 12, pending: 3, completed: 0 });
        expect(slots().map(layoutClasses)).toEqual(pending);
    });
});

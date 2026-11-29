import { NextIntlClientProvider } from "next-intl";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import en from "../../messages/en.json";

import { TabStrip, type TabStripItem } from "./TabStrip";

/** React only flushes `act` batches synchronously when this flag is set. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Key = "live" | "active" | "suspended";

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

function render(counts: Partial<Record<Key, number>> | undefined, value: Key = "live", variant?: "underline" | "pills") {
    const items: TabStripItem<Key>[] = (["live", "active", "suspended"] as const).map((key) => ({
        key,
        label: key,
        count: counts?.[key],
    }));
    act(() =>
        root.render(
            <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Tehran">
                <TabStrip label="Shops" items={items} value={value} onChange={() => {}} variant={variant} />
            </NextIntlClientProvider>,
        ),
    );
}

function tabs() {
    return Array.from(container.querySelectorAll<HTMLButtonElement>("[role=tab]"));
}

function badges() {
    return tabs().map((tab) => tab.querySelector<HTMLElement>("[data-slot=tab-count]"));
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
        .filter((token) => LAYOUT_CLASS.test(token.replace(/^[a-z-]+:/, "")))
        .sort();
}

describe("TabStrip count badges", () => {
    it("renders a placeholder badge slot for every tab before counts are known", () => {
        render(undefined);
        const slots = badges();
        expect(slots).toHaveLength(3);
        for (const slot of slots) {
            expect(slot).not.toBeNull();
            expect(slot?.dataset.state).toBe("pending");
            expect(slot?.textContent).toBe("–");
        }
    });

    it("keeps the last known counts when the counts go undefined (tab switch / refetch)", () => {
        render({ live: 3, active: 3, suspended: 0 });
        expect(badges().map((slot) => slot?.textContent)).toEqual(["3", "3", "0"]);

        render(undefined, "suspended");
        expect(badges().map((slot) => slot?.dataset.state)).toEqual(["ready", "ready", "ready"]);
        expect(badges().map((slot) => slot?.textContent)).toEqual(["3", "3", "0"]);

        render({ live: 4, active: 3, suspended: 1 }, "suspended");
        expect(badges().map((slot) => slot?.textContent)).toEqual(["4", "3", "1"]);
    });

    it("omits the slot entirely for strips that never carry counts", () => {
        act(() =>
            root.render(
                <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Tehran">
                    <TabStrip
                        label="Shop"
                        items={[
                            { key: "a", label: "A" },
                            { key: "b", label: "B" },
                        ]}
                        value="a"
                        onChange={() => {}}
                    />
                </NextIntlClientProvider>,
            ),
        );
        expect(container.querySelector("[data-slot=tab-count]")).toBeNull();
    });

    it.each(["underline", "pills"] as const)(
        "gives active and inactive %s tabs (and their badges) identical layout classes",
        (variant) => {
            for (const value of ["live", "active", "suspended"] as const) {
                render({ live: 3, active: 3, suspended: 0 }, value, variant);
                const [first, ...rest] = tabs().map(layoutClasses);
                for (const other of rest) expect(other).toEqual(first);
                const [firstBadge, ...restBadges] = badges().map(layoutClasses);
                for (const other of restBadges) expect(other).toEqual(firstBadge);
            }
            render(undefined, "live", variant);
            const pending = badges().map(layoutClasses);
            render({ live: 3, active: 3, suspended: 0 }, "live", variant);
            expect(badges().map(layoutClasses)).toEqual(pending);
        },
    );
});

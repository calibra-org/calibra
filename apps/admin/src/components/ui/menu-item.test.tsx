import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "./dropdown-menu";
import { MenuItemCheck } from "./menu-item";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";

declare global {
    var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

/** Base UI positions popups asynchronously; let its effects and microtasks settle. */
async function settle() {
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

/** The single-choice rule: the chosen row ends in a check, and no row anywhere draws a dot or circle. */
function expectEndCheckOnly(rows: HTMLElement[], chosen: HTMLElement) {
    for (const row of rows) {
        const last = row.lastElementChild;
        expect(last?.getAttribute("aria-hidden")).toBe("true");
        expect(row.querySelector(".rounded-full")).toBeNull();
        expect(row.firstElementChild?.querySelector("svg")).toBeNull();
        if (row === chosen) {
            expect(last?.querySelector("svg")).not.toBeNull();
        } else {
            expect(last?.querySelector("svg")).toBeNull();
        }
    }
}

describe("single-choice option rows", () => {
    it("a selected DropdownMenuRadioItem renders the check at the row end and no dot", async () => {
        act(() => {
            root.render(
                <DropdownMenu defaultOpen>
                    <DropdownMenuContent>
                        <DropdownMenuRadioGroup value="14">
                            <DropdownMenuRadioItem value="7">7 days</DropdownMenuRadioItem>
                            <DropdownMenuRadioItem value="14">14 days</DropdownMenuRadioItem>
                            <DropdownMenuRadioItem value="30">30 days</DropdownMenuRadioItem>
                        </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                </DropdownMenu>,
            );
        });
        await settle();

        const rows = [...document.body.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-radio-item"]')];
        expect(rows).toHaveLength(3);
        const chosen = rows.find((row) => row.getAttribute("aria-checked") === "true");
        expect(chosen?.textContent).toBe("14 days");
        expect(chosen?.hasAttribute("data-checked")).toBe(true);
        expectEndCheckOnly(rows, chosen as HTMLElement);
    });

    it("a selected SelectItem renders the check at the row end and no dot", async () => {
        act(() => {
            root.render(
                <Select defaultOpen value="paid">
                    <SelectTrigger>
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="pending">Pending</SelectItem>
                        <SelectItem value="paid">Paid</SelectItem>
                    </SelectContent>
                </Select>,
            );
        });
        await settle();

        const rows = [...document.body.querySelectorAll<HTMLElement>('[data-slot="select-item"]')];
        expect(rows).toHaveLength(2);
        const chosen = rows.find((row) => row.hasAttribute("data-selected"));
        expect(chosen?.textContent).toBe("Paid");
        expectEndCheckOnly(rows, chosen as HTMLElement);
    });

    it("MenuItemCheck keeps its slot when unselected so labels never shift", () => {
        act(() => {
            root.render(
                <>
                    <MenuItemCheck selected />
                    <MenuItemCheck selected={false} />
                </>,
            );
        });
        const [on, off] = container.querySelectorAll('[data-slot="menu-item-check"]');
        expect(on?.querySelector("svg")).not.toBeNull();
        expect(off?.querySelector("svg")).toBeNull();
        expect(off?.className).toContain("size-4");
        expect(on?.className).toContain("ms-auto");
    });
});

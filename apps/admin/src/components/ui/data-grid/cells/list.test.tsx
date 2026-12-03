import { NextIntlClientProvider } from "next-intl";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import fa from "../../../../../messages/fa.json";

import { DataGridCellList, type DataGridCellListItem } from "./list";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("#/lib/i18n/navigation", () => ({
    Link: ({
        children,
        href,
        className,
        onClick,
        ...rest
    }: {
        children: ReactNode;
        href: string;
        className?: string;
        onClick?: () => void;
    }) => (
        <a href={href} className={className} onClick={onClick} aria-label={(rest as { "aria-label"?: string })["aria-label"]}>
            {children}
        </a>
    ),
}));

/** Layout jsdom doesn't do: the cell is `CELL_WIDTH` wide, each chip `CHIP_WIDTH`, the «+N» counter 24px. */
let CELL_WIDTH = 150;
const CHIP_WIDTH = 60;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    vi.useFakeTimers();
    CELL_WIDTH = 150;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function rect(this: HTMLElement) {
        let width = 0;
        if (this.dataset.slot === "chip-list") width = CELL_WIDTH;
        else if (this.parentElement?.classList.contains("invisible")) width = this.textContent?.startsWith("+") ? 24 : CHIP_WIDTH;
        return { width, height: 20, x: 0, y: 0, top: 0, left: 0, right: width, bottom: 20, toJSON: () => ({}) } as DOMRect;
    });
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0));
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = "";
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

function render(node: ReactNode) {
    act(() =>
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                {node}
            </NextIntlClientProvider>,
        ),
    );
}

const cell = () => container.querySelector<HTMLElement>('[data-slot="chip-list"]')!;
/** The chips actually drawn in the cell (not the off-screen measuring row, not the sr-only summary). */
const visibleChips = () => [...cell().querySelectorAll<HTMLElement>(':scope > [aria-hidden="true"]:not(.invisible) > *')];
const popup = () => document.querySelector<HTMLElement>('[data-slot="hover-card-content"]');

function openWithKeyboard() {
    act(() => cell().focus());
    act(() => {
        cell().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    act(() => vi.runOnlyPendingTimers());
}

const TERMS = ["لپ تاپ", "گوشی موبایل", "لوازم جانبی", "تبلت"];

describe("DataGridCellList in the cell", () => {
    it("draws exactly the whole chips the fit allows, then «+N», and never a clipped one", () => {
        /** 150px: two chips (124) + gap + counter (24) = 152 do not fit, so one chip + «+۳». */
        render(<DataGridCellList items={TERMS.map((label) => ({ key: label, label }))} locale="fa" />);
        const drawn = visibleChips();
        expect(drawn.map((chip) => chip.textContent)).toEqual(["لپ تاپ", "+۳"]);
        expect(cell().dataset.shown).toBe("1");
        /** A whole chip never shrinks: no truncate, no `min-w-0`. */
        expect(drawn[0]?.className).toContain("shrink-0");
        expect(drawn[0]?.className).not.toContain("truncate");
    });

    it("shows every chip with no counter when they all fit", () => {
        CELL_WIDTH = 400;
        render(<DataGridCellList items={TERMS.map((label) => ({ key: label, label }))} locale="fa" />);
        expect(visibleChips().map((chip) => chip.textContent)).toEqual(TERMS);
    });

    it("ellipsizes the first chip only when not even one whole chip fits", () => {
        CELL_WIDTH = 50;
        render(<DataGridCellList items={TERMS.map((label) => ({ key: label, label }))} locale="fa" />);
        const drawn = visibleChips();
        expect(drawn.map((chip) => chip.textContent)).toEqual(["لپ تاپ", "+۳"]);
        expect(drawn[0]?.className).toContain("truncate");
        expect(drawn[0]?.className).toContain("min-w-0");
    });

    it("renders the grid's muted dash for an empty list", () => {
        render(<DataGridCellList items={[]} locale="fa" />);
        expect(container.textContent).toBe("—");
    });

    it("carries no title: the hover card is the one place the full list shows", () => {
        render(<DataGridCellList items={TERMS.map((label) => ({ key: label, label }))} locale="fa" title="همه" />);
        expect(container.querySelectorAll("[title]")).toHaveLength(0);
    });
});

describe("DataGridCellList hover card", () => {
    it("lists every value with working filter, open and link actions, reachable from the keyboard", () => {
        const onSelect = vi.fn();
        const onOpen = vi.fn();
        const items: DataGridCellListItem[] = [
            ...TERMS.map((label) => ({ key: label, label, onSelect: () => onSelect(label), onOpen: () => onOpen(label) })),
            { key: "link", label: "SUMMER25", href: "/coupons?q=SUMMER25" },
        ];
        render(
            <DataGridCellList
                items={items}
                locale="fa"
                title="همه دسته‌بندی‌ها"
                hint="روی هر مورد بزنید"
                selectLabel={(name) => `فیلتر با ${name}`}
            />,
        );
        expect(popup()).toBeNull();
        openWithKeyboard();
        const card = popup();
        expect(card).not.toBeNull();
        expect(card?.textContent).toContain("همه دسته‌بندی‌ها");
        expect(card?.textContent).toContain("۵");
        /** Every value, not just the hidden ones. */
        expect([...card!.querySelectorAll("li")].map((li) => li.textContent)).toEqual([...TERMS, "SUMMER25"]);
        /** Focus moved into the card, on the first value. */
        expect(document.activeElement?.textContent).toBe("لپ تاپ");

        const filter = card!.querySelector<HTMLButtonElement>('button[aria-label="فیلتر با تبلت"]');
        const open = card!.querySelector<HTMLButtonElement>('button[aria-label="باز کردن گوشی موبایل"]');
        const link = card!.querySelector<HTMLAnchorElement>('a[href="/coupons?q=SUMMER25"]');
        expect(link?.textContent).toBe("SUMMER25");
        act(() => open?.click());
        expect(onOpen).toHaveBeenCalledWith("گوشی موبایل");

        openWithKeyboard();
        act(() => popup()?.querySelector<HTMLButtonElement>('button[aria-label="فیلتر با تبلت"]')?.click());
        expect(filter).not.toBeNull();
        expect(onSelect).toHaveBeenCalledWith("تبلت");
    });

    it("closes on Escape and hands focus back to the cell", () => {
        render(<DataGridCellList items={TERMS.map((label) => ({ key: label, label, onSelect: () => {} }))} locale="fa" />);
        openWithKeyboard();
        expect(popup()).not.toBeNull();
        act(() => {
            document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        });
        act(() => vi.runAllTimers());
        expect(cell().getAttribute("aria-expanded")).toBe("false");
        expect(document.activeElement).toBe(cell());
    });

    it("keeps Enter away from the grid row while the cell has a card to open", () => {
        const onRowKey = vi.fn();
        render(
            // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- stands in for the grid's row key handler
            <div onKeyDown={onRowKey}>
                <DataGridCellList items={TERMS.map((label) => ({ key: label, label }))} locale="fa" />
            </div>,
        );
        openWithKeyboard();
        expect(onRowKey).not.toHaveBeenCalled();
    });

    it("is not focusable and opens nothing when every plain value is already on screen", () => {
        CELL_WIDTH = 400;
        render(<DataGridCellList items={TERMS.map((label) => ({ key: label, label }))} locale="fa" />);
        expect(cell().hasAttribute("tabindex")).toBe(false);
        openWithKeyboard();
        expect(popup()).toBeNull();
    });
});

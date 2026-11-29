import { NextIntlClientProvider } from "next-intl";
import { act, type ReactNode, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useSortableOrder } from "#/lib/queries/use-sortable-order";

import en from "../../../messages/en.json";
import fa from "../../../messages/fa.json";

import { SortableHandle, SortableItem, SortableList } from "./sortable-list";

/** React only flushes `act` batches synchronously when this flag is set. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Row {
    id: number;
    name: string;
}

const ROWS: Row[] = [
    { id: 1, name: "Starter" },
    { id: 2, name: "Growth" },
    { id: 3, name: "Scale" },
];

const ROW_HEIGHT = 40;

let container: HTMLDivElement;
let root: Root;

/**
 * jsdom has no layout, so dnd-kit's keyboard coordinates would see every row at (0, 0). Give each
 * row a rect from its position in the list so ↑/↓ resolve to real neighbours.
 */
function stubLayout() {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
        const row = this.closest("[data-sortable-id]");
        const siblings = row?.parentElement ? Array.from(row.parentElement.children) : [];
        const index = row === null ? 0 : siblings.indexOf(row);
        const top = index * ROW_HEIGHT;
        return {
            x: 0,
            y: top,
            top,
            left: 0,
            right: 300,
            bottom: top + ROW_HEIGHT,
            width: 300,
            height: ROW_HEIGHT,
            toJSON: () => ({}),
        } as DOMRect;
    });
}

beforeEach(() => {
    stubLayout();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.useRealTimers();
});

function withIntl(locale: "fa" | "en", node: ReactNode) {
    return (
        <NextIntlClientProvider locale={locale} messages={locale === "fa" ? fa : en} timeZone="Asia/Tehran">
            {node}
        </NextIntlClientProvider>
    );
}

function List({
    rows = ROWS,
    onReorder,
    disabled,
    canMove,
}: {
    rows?: Row[];
    onReorder: (ids: Array<string | number>) => void;
    disabled?: boolean;
    canMove?: (move: { id: string | number; from: number; to: number }) => true | string;
}) {
    return (
        <SortableList
            id="test-list"
            items={rows}
            getId={(row) => row.id}
            getLabel={(row) => row.name}
            onReorder={(ids) => onReorder(ids)}
            disabled={disabled}
            canMove={canMove}
            renderOverlay={(row) => <div>{row.name}</div>}
        >
            <ul>
                {rows.map((row) => (
                    <SortableItem key={row.id} id={row.id}>
                        {(handle) => (
                            <>
                                <SortableHandle {...handle} />
                                <span>{row.name}</span>
                            </>
                        )}
                    </SortableItem>
                ))}
            </ul>
        </SortableList>
    );
}

function handles(): HTMLButtonElement[] {
    return Array.from(container.querySelectorAll<HTMLButtonElement>("button[aria-label]"));
}

async function key(target: HTMLElement, code: string) {
    await act(async () => {
        target.dispatchEvent(new KeyboardEvent("keydown", { code, key: code, bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

/** Space picks the row up, ArrowDown moves it one slot, Space drops it. */
async function moveDownOne(handle: HTMLElement) {
    handle.focus();
    await key(handle, "Space");
    await key(handle, "ArrowDown");
    await key(handle, "Space");
}

describe("SortableList", () => {
    it("keeps a click on the grip from reaching a clickable row", () => {
        const onRowClick = vi.fn();
        act(() =>
            root.render(
                withIntl(
                    "en",
                    <div onClick={onRowClick} onKeyDown={onRowClick} role="presentation">
                        <List onReorder={vi.fn()} />
                    </div>,
                ),
            ),
        );
        act(() => handles()[0]!.click());
        expect(onRowClick).not.toHaveBeenCalled();
    });

    it("labels each grip with the row name in the active locale", () => {
        act(() => root.render(withIntl("fa", <List onReorder={vi.fn()} />)));
        expect(handles().map((h) => h.getAttribute("aria-label"))).toEqual([
            "جابه‌جایی Starter",
            "جابه‌جایی Growth",
            "جابه‌جایی Scale",
        ]);
        act(() => root.render(withIntl("en", <List onReorder={vi.fn()} />)));
        expect(handles()[0]?.getAttribute("aria-label")).toBe("Move Starter");
    });

    it("reorders from the keyboard and reports the full next id list", async () => {
        const onReorder = vi.fn();
        act(() => root.render(withIntl("en", <List onReorder={onReorder} />)));
        await moveDownOne(handles()[0]!);
        expect(onReorder).toHaveBeenCalledTimes(1);
        expect(onReorder).toHaveBeenCalledWith([2, 1, 3]);
    });

    it("cancels a keyboard drag with Escape", async () => {
        const onReorder = vi.fn();
        act(() => root.render(withIntl("en", <List onReorder={onReorder} />)));
        const handle = handles()[0]!;
        handle.focus();
        await key(handle, "Space");
        await key(handle, "ArrowDown");
        await key(handle, "Escape");
        expect(onReorder).not.toHaveBeenCalled();
    });

    it("refuses a drop that canMove rejects", async () => {
        const onReorder = vi.fn();
        const canMove = vi.fn(() => "nope");
        act(() => root.render(withIntl("en", <List onReorder={onReorder} canMove={canMove} />)));
        await moveDownOne(handles()[0]!);
        expect(canMove).toHaveBeenCalledWith({ id: 1, from: 0, to: 1 });
        expect(onReorder).not.toHaveBeenCalled();
    });

    it("locks every grip while disabled", async () => {
        const onReorder = vi.fn();
        act(() => root.render(withIntl("en", <List onReorder={onReorder} disabled />)));
        for (const handle of handles()) {
            expect(handle.getAttribute("aria-disabled")).toBe("true");
            expect(handle.tabIndex).toBe(-1);
        }
        await moveDownOne(handles()[0]!);
        expect(onReorder).not.toHaveBeenCalled();
    });

    it("announces pick-up and drop positions for screen readers", async () => {
        act(() => root.render(withIntl("en", <List onReorder={vi.fn()} />)));
        const handle = handles()[0]!;
        handle.focus();
        await key(handle, "Space");
        /** dnd-kit fires `onDragOver` (the row over itself) right after the pick-up, so either line may be live. */
        expect(document.body.textContent).toMatch(/Picked up Starter\. Position 1 of 3\.|Starter moved to position 1 of 3\./);
        await key(handle, "ArrowDown");
        expect(document.body.textContent).toContain("Starter moved to position 2 of 3.");
        await key(handle, "Space");
        expect(document.body.textContent).toContain("Starter dropped at position 2 of 3.");
    });
});

describe("useSortableOrder", () => {
    function Harness({ persist, rows }: { persist: (ids: number[]) => Promise<unknown>; rows: Row[] }) {
        const order = useSortableOrder({ items: rows, getId: (row: Row) => row.id, persist, delayMs: 500 });
        return (
            <>
                <output data-testid="order">{order.ordered.map((row) => row.id).join(",")}</output>
                <output data-testid="busy">{String(order.isBusy)}</output>
                <button type="button" data-testid="a" onClick={() => order.reorder([2, 1, 3])}>
                    swap first two
                </button>
                <button type="button" data-testid="b" onClick={() => order.reorder([3, 2, 1])}>
                    reverse
                </button>
                <button type="button" data-testid="back" onClick={() => order.reorder([1, 2, 3])}>
                    restore
                </button>
            </>
        );
    }

    function ServerBacked({ persist }: { persist: (ids: number[]) => Promise<void> }) {
        const [rows, setRows] = useState(ROWS);
        return (
            <Harness
                rows={rows}
                persist={async (ids) => {
                    await persist(ids);
                    setRows(ids.map((id) => ROWS.find((row) => row.id === id)!));
                }}
            />
        );
    }

    const text = (id: string) => container.querySelector(`[data-testid="${id}"]`)!.textContent;
    const click = (id: string) => act(() => container.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!.click());

    it("reorders optimistically and collapses a burst of drops into one write", async () => {
        vi.useFakeTimers();
        const persist = vi.fn(async () => undefined);
        act(() => root.render(withIntl("en", <ServerBacked persist={persist} />)));
        click("a");
        expect(text("order")).toBe("2,1,3");
        click("b");
        expect(text("order")).toBe("3,2,1");
        expect(persist).not.toHaveBeenCalled();
        await act(async () => {
            await vi.advanceTimersByTimeAsync(600);
        });
        expect(persist).toHaveBeenCalledTimes(1);
        expect(persist).toHaveBeenCalledWith([3, 2, 1]);
        expect(text("order")).toBe("3,2,1");
        expect(text("busy")).toBe("false");
    });

    it("writes nothing when the rows end up back in the committed order", async () => {
        vi.useFakeTimers();
        const persist = vi.fn(async () => undefined);
        act(() => root.render(withIntl("en", <ServerBacked persist={persist} />)));
        click("a");
        click("back");
        await act(async () => {
            await vi.advanceTimersByTimeAsync(600);
        });
        expect(persist).not.toHaveBeenCalled();
        expect(text("order")).toBe("1,2,3");
    });

    it("rolls back when the write fails (the global mutation handler toasts)", async () => {
        vi.useFakeTimers();
        const persist = vi.fn(async () => {
            throw new Error("boom");
        });
        act(() => root.render(withIntl("en", <ServerBacked persist={persist} />)));
        click("a");
        expect(text("order")).toBe("2,1,3");
        await act(async () => {
            await vi.advanceTimersByTimeAsync(600);
        });
        expect(persist).toHaveBeenCalledTimes(1);
        expect(text("order")).toBe("1,2,3");
    });
});

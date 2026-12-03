/**
 * The sheet system end to end in jsdom, over the admin's real URL adapter and the browser's real
 * session history (nuqs' plain React adapter, which writes `history.pushState` and listens to
 * `popstate`): opening pushes, Back closes the top layer, Forward reopens it, a reload restores the
 * stack, prev / next replace, Esc closes only the top layer, a bad handle renders not-found, and a
 * dirty layer asks before it closes.
 */
import { createSheetSystem, sheetParams } from "@raayti/panel-kit/sheets";
import { NextIntlClientProvider } from "next-intl";
import { NuqsAdapter } from "nuqs/adapters/react";
import { act, type ReactNode, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import messages from "../../../messages/en.json";

import { SheetGuard } from "./guard";
import { useUrlSheetStackStore } from "./url-store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};
/** Base UI waits on running animations before it unmounts a popup; jsdom has none. */
Element.prototype.getAnimations ??= () => [];

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));

type TestId = "test.first" | "test.second";
const system = createSheetSystem<TestId>({ useStackStore: useUrlSheetStackStore });
const { defineSheet, useCloseSheet, SheetLink } = system;

function First(): ReactNode {
    const params = firstSheet.useParams();
    const step = firstSheet.useOpen();
    const close = useCloseSheet();
    const [dirty, setDirty] = useState(false);
    if (params === null) return null;
    return (
        <SheetGuard when={dirty}>
            <p data-testid="first">first:{params.id}</p>
            <button type="button" onClick={() => step({ id: params.id + 1 }, { mode: "replace" })}>
                next record
            </button>
            <button type="button" onClick={() => setDirty(true)}>
                edit
            </button>
            <button type="button" onClick={() => close()}>
                cancel
            </button>
            <SheetLink to={secondSheet.entry({ id: 2 })}>open second</SheetLink>
        </SheetGuard>
    );
}

function Second(): ReactNode {
    const params = secondSheet.useParams();
    return <p data-testid="second">second:{params?.id}</p>;
}

const firstSheet = defineSheet({
    id: "test.first",
    params: sheetParams.id(),
    load: () => Promise.resolve({ First }),
    exportName: "First",
    loaderMinDurationMs: 0,
    shell: { title: "First sheet" },
});
const secondSheet = defineSheet({
    id: "test.second",
    params: sheetParams.id(),
    load: () => Promise.resolve({ Second }),
    exportName: "Second",
    loaderMinDurationMs: 0,
    shell: { title: "Second sheet" },
});

function Page() {
    const open = firstSheet.useOpen();
    return (
        <button type="button" onClick={() => open({ id: 1 })}>
            open first
        </button>
    );
}

let container: HTMLDivElement;
let root: Root;

async function mount(url = "/") {
    window.history.replaceState(null, "", url);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => {
        root.render(
            <NextIntlClientProvider locale="en" messages={messages} timeZone="Asia/Tehran">
                <NuqsAdapter>
                    <Page />
                    <firstSheet.Host />
                    <secondSheet.Host />
                </NuqsAdapter>
            </NextIntlClientProvider>,
        );
    });
    await settle();
}

/** Let React, Base UI and nuqs' URL queue flush (nuqs batches writes on a short timer). */
async function settle(rounds = 8) {
    for (let round = 0; round < rounds; round += 1) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 15));
        });
    }
}

async function until(check: () => boolean, label: string) {
    for (let attempt = 0; attempt < 60; attempt += 1) {
        if (check()) return;
        await settle(1);
    }
    throw new Error(`timed out waiting for ${label}; url=${location.search}`);
}

const sheets = () => decodeURIComponent(new URLSearchParams(window.location.search).get("sheets") ?? "");
const text = (testId: string) => document.querySelector(`[data-testid="${testId}"]`)?.textContent ?? null;
const button = (label: string) =>
    [...document.querySelectorAll("button, a")].find((node) => node.textContent?.trim() === label) as HTMLElement | undefined;

async function click(label: string) {
    const node = button(label);
    if (node === undefined) throw new Error(`no control "${label}"`);
    await act(async () => {
        node.click();
    });
    await settle();
}

async function back() {
    await act(async () => {
        window.history.back();
    });
    await settle();
}

async function forward() {
    await act(async () => {
        window.history.forward();
    });
    await settle();
}

beforeEach(() => {
    window.history.replaceState(null, "", "/");
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = "";
});

describe("history", () => {
    it("opening pushes an entry: Back closes the sheet and Forward reopens it", async () => {
        await mount("/marketing/deals?status=live");
        const before = window.history.length;
        await click("open first");
        await until(() => text("first") === "first:1", "the first sheet");
        expect(sheets()).toBe("test.first~1");
        expect(new URLSearchParams(location.search).get("status")).toBe("live");
        expect(window.history.length).toBe(before + 1);

        await back();
        await until(() => sheets() === "" && text("first") === null, "the sheet to close");
        await forward();
        await until(() => text("first") === "first:1", "the sheet to reopen");
    });

    it("a reload restores the whole stack, and only the top layer offers Back", async () => {
        await mount("/products/reviews?sheets=test.first~3,test.second~4");
        await until(() => text("first") === "first:3" && text("second") === "second:4", "both layers");
        const backButtons = document.querySelectorAll('[aria-label="Back to the previous sheet"]');
        expect(backButtons).toHaveLength(1);
        expect(backButtons[0]?.closest('[data-slot="sheet-content"]')?.textContent).toContain("Second sheet");
    });

    it("prev / next replaces the entry, so Back leaves the sheet instead of replaying records", async () => {
        await mount();
        await click("open first");
        await until(() => text("first") === "first:1", "the first sheet");
        const length = window.history.length;
        await click("next record");
        await until(() => text("first") === "first:2", "the next record");
        expect(window.history.length).toBe(length);
        expect(sheets()).toBe("test.first~2");
        await back();
        await until(() => sheets() === "", "the sheet to close");
    });
});

describe("stacking", () => {
    it("a link inside a sheet stacks above it; Esc and Back close only the top layer", async () => {
        await mount();
        await click("open first");
        await until(() => text("first") === "first:1", "the first sheet");
        const link = button("open second") as HTMLAnchorElement;
        expect(link.getAttribute("href")).toBe("?sheets=test.first~1,test.second~2");
        expect(link.hasAttribute("data-sheet-link")).toBe(true);
        await click("open second");
        await until(() => text("second") === "second:2", "the second sheet");
        expect(sheets()).toBe("test.first~1,test.second~2");

        await act(async () => {
            document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        });
        await until(() => sheets() === "test.first~1", "Esc to close the top layer");
        expect(text("first")).toBe("first:1");

        await click("open second");
        await until(() => sheets() === "test.first~1,test.second~2", "the second sheet again");
        await back();
        await until(() => sheets() === "test.first~1", "Back to pop one layer");
        expect(text("first")).toBe("first:1");
    });

    it("a handle the params schema rejects renders the not-found state inside the sheet", async () => {
        await mount("/?sheets=test.first~abc");
        await until(() => document.querySelector('[data-testid="sheet-not-found"]') !== null, "not found");
        expect(document.body.textContent).toContain("Not found");
        await click("Close");
        await until(() => sheets() === "", "the bad layer to close");
    });
});

describe("unsaved changes", () => {
    it("a dirty layer asks before it closes; Stay keeps it, Discard closes it", async () => {
        await mount();
        await click("open first");
        await until(() => text("first") === "first:1", "the first sheet");
        await click("edit");
        await click("cancel");
        await until(() => document.body.textContent?.includes("Unsaved changes") === true, "the question");
        expect(sheets()).toBe("test.first~1");

        await click("Stay");
        expect(sheets()).toBe("test.first~1");
        expect(text("first")).toBe("first:1");

        await click("cancel");
        await until(() => button("Discard changes") !== undefined, "the question again");
        await click("Discard changes");
        await until(() => sheets() === "", "the layer to close");
    });

    it("Back with a dirty layer asks instead of closing", async () => {
        await mount();
        await click("open first");
        await until(() => text("first") === "first:1", "the first sheet");
        await click("edit");
        await back();
        await until(() => document.body.textContent?.includes("Unsaved changes") === true, "the question");
        expect(sheets()).toBe("test.first~1");
        expect(text("first")).toBe("first:1");
    });
});

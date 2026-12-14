import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AdminMedia } from "#/lib/types";
import { TestShop } from "#/test/shop-fixture";

import messages from "../../../messages/en.json";

/** React only flushes `act` batches synchronously when this flag is set. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

Element.prototype.scrollIntoView ??= () => undefined;

globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};

const apiGet = vi.fn();
vi.mock("#/lib/queries/api-client", () => ({
    setActiveShop: () => undefined,
    getActiveShop: () => null,
    apiGet: (...args: unknown[]) => apiGet(...args),
    apiMutate: vi.fn(),
    apiUpload: vi.fn(),
    proxyErrorMessage: () => null,
}));

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("#/lib/i18n/navigation", () => ({
    useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
    Link: (props: { children?: unknown }) => props.children,
}));

const { MediaPicker } = await import("./media-picker");

function wire(id: number) {
    return {
        id,
        kind: "image",
        url: `https://cdn.test/${id}.webp`,
        filename: `file-${id}.webp`,
        title: null,
        alt: null,
        caption: null,
        description: null,
        mime: "image/webp",
        width: 10,
        height: 10,
        variants: null,
        size_bytes: 100,
        uploaded_by_user_id: null,
        usage_count: 1,
        created_at: "2026-11-01T00:00:00.000Z",
        updated_at: null,
    };
}

/** Every file: ids 1–6. The «Products» smart group: ids 101–103. */
function listFor(query: Record<string, unknown>) {
    const ids = query.group === "products" ? [101, 102, 103] : [1, 2, 3, 4, 5, 6];
    return { data: ids.map(wire), meta: { page: 1, limit: 60, total: ids.length, lastPage: 1 } };
}

const OVERVIEW = {
    total: 9,
    images: 9,
    files: 0,
    unfiled: 9,
    folders: [],
    groups: { products: 3, categories: 0, brands: 0, collections: 0, banners: 0, design: 0, pages: 0, posts: 0, unused: 0 },
};

let container: HTMLDivElement;
let root: Root;
let client: QueryClient;

beforeEach(() => {
    window.sessionStorage.clear();
    apiGet.mockReset();
    apiGet.mockImplementation(async (path: string, options: { query?: Record<string, unknown> }) => {
        if (path === "media/overview") return { data: OVERVIEW };
        if (path === "media") return listFor(options.query ?? {});
        throw new Error(`unexpected GET ${path}`);
    });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    client.clear();
});

async function flush() {
    for (let i = 0; i < 5; i += 1) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 20));
        });
    }
}

async function renderPicker(props: Partial<Parameters<typeof MediaPicker>[0]> & Pick<Parameters<typeof MediaPicker>[0], "mode">) {
    const onSelect = vi.fn();
    const onOpenChange = vi.fn();
    await act(async () => {
        root.render(
            <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
                <QueryClientProvider client={client}>
                    <TestShop>
                        <MediaPicker open value={null} onOpenChange={onOpenChange} onSelect={onSelect} {...props} />
                    </TestShop>
                </QueryClientProvider>
            </NextIntlClientProvider>,
        );
    });
    /** The body loads apart from the dialog shell: wait for its footer. */
    for (let i = 0; i < 50 && document.querySelector("[data-slot='media-picker'] footer button") === null; i += 1) await flush();
    await flush();
    return { onSelect, onOpenChange };
}

const tiles = () => Array.from(document.querySelectorAll<HTMLButtonElement>("[data-tile-index]"));
const tile = (id: number) => document.querySelector<HTMLButtonElement>(`[data-media-id="${id}"]`);
const mark = (id: number) => tile(id)?.parentElement?.querySelector('[data-slot="pick-mark"]')?.textContent ?? null;

async function key(target: HTMLElement, name: string, init: KeyboardEventInit = {}) {
    await act(async () => {
        target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init }));
    });
    await flush();
}

async function click(target: HTMLElement | null | undefined) {
    await act(async () => target?.click());
    await flush();
}

/** A rail row: its label, then the count from the overview. */
const railRow = (label: string) =>
    Array.from(document.querySelectorAll<HTMLButtonElement>("nav button")).find((entry) =>
        entry.textContent?.trim().startsWith(label),
    );

const button = (label: string) =>
    Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((entry) => entry.textContent?.trim() === label);

describe("MediaPicker keyboard (single mode)", () => {
    it("moves between tiles with the arrows, previews on Space and picks on Enter", async () => {
        const { onSelect, onOpenChange } = await renderPicker({ mode: "single", accept: "image" });
        expect(tiles().map((entry) => entry.dataset.mediaId)).toEqual(["1", "2", "3", "4", "5", "6"]);

        tiles()[0]?.focus();
        await key(tiles()[0] as HTMLElement, "ArrowRight");
        expect(document.activeElement).toBe(tiles()[1]);

        /** Space previews in the lightbox and leaves the choice alone. */
        await key(tiles()[1] as HTMLElement, " ");
        expect(button(messages.MediaPicker.previewPick)).toBeDefined();
        expect(tile(2)?.getAttribute("aria-pressed")).toBe("false");

        /** Enter picks the focused file at once and closes. */
        await key(tiles()[1] as HTMLElement, "Enter");
        expect(onSelect).toHaveBeenCalledTimes(1);
        expect((onSelect.mock.calls[0]?.[0] as AdminMedia | undefined)?.id).toBe(2);
        expect(onOpenChange).toHaveBeenCalledWith(false);
    });

    it("a double click picks at once; a click only selects", async () => {
        const { onSelect } = await renderPicker({ mode: "single" });
        await click(tile(3));
        expect(tile(3)?.getAttribute("aria-pressed")).toBe("true");
        expect(onSelect).not.toHaveBeenCalled();
        await act(async () => {
            tile(4)?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
        });
        expect((onSelect.mock.calls[0]?.[0] as AdminMedia | undefined)?.id).toBe(4);
    });

    it("locks the list to images when the consumer takes images only", async () => {
        await renderPicker({ mode: "single", accept: "image" });
        const listCalls = apiGet.mock.calls.filter(([path]) => path === "media");
        expect(listCalls.every(([, options]) => options.query.type === "image")).toBe(true);
    });
});

describe("MediaPicker selection (multi mode)", () => {
    it("numbers the tiles in the order chosen and keeps the choice across a smart group", async () => {
        const { onSelect } = await renderPicker({ mode: "multiple" });
        await click(tile(3));
        await click(tile(1));
        expect(mark(3)).toBe("1");
        expect(mark(1)).toBe("2");

        /** Another scope: the earlier choice is off screen but still chosen. */
        await click(railRow(messages.Media.library.group.products));
        expect(tiles().map((entry) => entry.dataset.mediaId)).toEqual(["101", "102", "103"]);
        await click(tile(102));
        expect(mark(102)).toBe("3");

        await click(button(messages.MediaPicker.buttons.select));
        const picked = onSelect.mock.calls[0]?.[0] as AdminMedia[];
        expect(picked.map((row) => row.id)).toEqual([3, 1, 102]);
    });

    it("Ctrl+A selects every loaded tile after the existing choice, and again clears them", async () => {
        await renderPicker({ mode: "multiple" });
        await click(tile(5));
        await key(tiles()[0] as HTMLElement, "a", { ctrlKey: true });
        expect(tiles().map((entry) => mark(Number(entry.dataset.mediaId)))).toEqual(["2", "3", "4", "5", "1", "6"]);
        await key(tiles()[0] as HTMLElement, "a", { ctrlKey: true });
        expect(tiles().every((entry) => entry.getAttribute("aria-pressed") === "false")).toBe(true);
    });

    it("reviews the selection in order and removes from it", async () => {
        await renderPicker({ mode: "multiple" });
        await click(tile(6));
        await click(tile(2));
        await click(button(messages.MediaPicker.selectedView.replace("{count}", "2")));
        expect(tiles().map((entry) => entry.dataset.mediaId)).toEqual(["6", "2"]);
        await click(tile(6));
        expect(tiles().map((entry) => entry.dataset.mediaId)).toEqual(["2"]);
    });

    it("resolves preselected files that are not on the loaded page by id", async () => {
        apiGet.mockImplementation(async (path: string, options: { query?: Record<string, unknown> }) => {
            if (path === "media/overview") return { data: OVERVIEW };
            if (path === "media" && options.query?.["filter[]"] !== undefined) return { data: [wire(900)] };
            if (path === "media") return listFor(options.query ?? {});
            throw new Error(`unexpected GET ${path}`);
        });
        const { onSelect } = await renderPicker({ mode: "multiple", value: [900] });
        await click(tile(1));
        await click(button(messages.MediaPicker.buttons.select));
        expect((onSelect.mock.calls[0]?.[0] as AdminMedia[] | undefined)?.map((row) => row.id)).toEqual([900, 1]);
        const byId = apiGet.mock.calls.find(([path, options]) => path === "media" && options.query["filter[]"] !== undefined);
        expect(byId?.[1].query["filter[]"]).toEqual(["id:in:900"]);
    });
});

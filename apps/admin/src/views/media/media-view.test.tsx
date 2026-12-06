import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TestShop } from "#/test/shop-fixture";

import messages from "../../../messages/en.json";

/** React only flushes `act` batches synchronously when this flag is set. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("#/lib/i18n/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));

const { MediaView } = await import("./media-view");

const TOTAL = 150;

/** Fake `GET media`: 150 rows served in `limit`-sized pages, newest id first. */
function mediaPage(query: { page: number; limit: number }) {
    const start = (query.page - 1) * query.limit;
    const count = Math.max(0, Math.min(query.limit, TOTAL - start));
    return {
        data: Array.from({ length: count }, (_, i) => {
            const id = TOTAL - start - i;
            return {
                id,
                kind: "image",
                url: `https://cdn.test/${id}.webp`,
                filename: `${id}.webp`,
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
                created_at: "2026-11-01T00:00:00.000Z",
                updated_at: null,
            };
        }),
        meta: { page: query.page, limit: query.limit, total: TOTAL, lastPage: Math.ceil(TOTAL / query.limit) },
    };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    apiGet.mockReset();
    apiGet.mockImplementation(async (path: string, options: { query?: { page: number; limit: number } }) => {
        if (path === "media/months") return { data: [] };
        if (path === "media" && options.query) return mediaPage(options.query);
        throw new Error(`unexpected GET ${path}`);
    });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

async function flush() {
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

function listRequests() {
    return apiGet.mock.calls
        .filter(([path]) => path === "media")
        .map(([, options]) => ({ page: options.query.page, limit: options.query.limit }));
}

function loadMoreButton() {
    return Array.from(container.querySelectorAll("button")).find((button) => button.textContent === messages.Media.loadMore);
}

describe("MediaView load more", () => {
    it("fetches the next page with the same limit instead of re-requesting page 1 with a bigger one", async () => {
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        await act(async () => {
            root.render(
                <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
                    <NuqsTestingAdapter hasMemory>
                        <QueryClientProvider client={client}>
                            <TestShop>
                                <MediaView />
                            </TestShop>
                        </QueryClientProvider>
                    </NuqsTestingAdapter>
                </NextIntlClientProvider>,
            );
        });
        await flush();
        expect(listRequests()).toEqual([{ page: 1, limit: 60 }]);

        await act(async () => loadMoreButton()?.click());
        await flush();
        await act(async () => loadMoreButton()?.click());
        await flush();

        expect(listRequests()).toEqual([
            { page: 1, limit: 60 },
            { page: 2, limit: 60 },
            { page: 3, limit: 60 },
        ]);
        expect(container.querySelectorAll("img").length).toBeGreaterThan(0);
        expect(loadMoreButton()).toBeUndefined();
        client.clear();
    });
});

describe("MediaView fill layout", () => {
    /**
     * Fill mode needs the frame to be a flex column (so the empty state can grow into the card's
     * rest and centre) and a containing block (so the list's absolutely positioned `sr-only` cells
     * stay inside its scroll instead of stretching `<main>`). jsdom has no layout, so the classes
     * that produce both are the contract.
     */
    it("centres the empty state in a frame that contains its own overflow", async () => {
        apiGet.mockImplementation(async (path: string, options: { query?: { page: number; limit: number } }) => {
            if (path === "media/months") return { data: [] };
            if (path === "media" && options.query) {
                return { data: [], meta: { page: 1, limit: options.query.limit, total: 0, lastPage: 1 } };
            }
            throw new Error(`unexpected GET ${path}`);
        });
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        await act(async () => {
            root.render(
                <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
                    <NuqsTestingAdapter hasMemory>
                        <QueryClientProvider client={client}>
                            <TestShop>
                                <MediaView />
                            </TestShop>
                        </QueryClientProvider>
                    </NuqsTestingAdapter>
                </NextIntlClientProvider>,
            );
        });
        await flush();

        const frame = container.querySelector<HTMLElement>('[data-slot="stable-height"]');
        expect(frame?.classList).toContain("relative");
        expect(frame?.classList).toContain("flex");
        expect(frame?.classList).toContain("flex-col");
        const empty = frame?.querySelector<HTMLElement>(':scope > [data-slot="empty-state"]');
        expect(empty?.textContent).toContain(messages.Media.emptyList.empty.title);
        expect(empty?.classList).toContain("flex-1");
        client.clear();
    });
});

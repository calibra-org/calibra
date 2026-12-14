import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AdminMedia } from "#/lib/types";

/**
 * `useMediaMapByIds`: a blog post holds up to 150 pictures, more than one `media` request may list
 * (100), so the ids go in chunks and every picture comes back.
 */

const apiGet = vi.fn();
vi.mock("#/lib/queries/api-client", () => ({
    apiGet: (...args: unknown[]) => apiGet(...args),
    apiMutate: vi.fn(),
    apiUpload: vi.fn(),
}));

const { useMediaMapByIds } = await import("./queries");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The ids of a `filter[]=id:in:…` query. */
function requestedIds(options: { query: { "filter[]": string[] } }): number[] {
    const filter = options.query["filter[]"].join(",");
    return [...filter.matchAll(/\d+/g)].map((match) => Number(match[0])).filter((id) => id >= 1000);
}

const wire = (id: number) => ({
    id,
    kind: "image",
    url: `https://media.test/${id}.webp`,
    filename: `${id}.webp`,
    title: null,
    alt: null,
    caption: null,
    description: null,
    mime: "image/webp",
    width: 10,
    height: 10,
    variants: null,
    size_bytes: 1,
    uploaded_by_user_id: null,
    created_at: null,
    updated_at: null,
});

afterEach(() => apiGet.mockReset());

async function lookup(ids: number[]): Promise<Map<number, AdminMedia> | undefined> {
    apiGet.mockImplementation(async (_path: string, options: { query: { "filter[]": string[] } }) => ({
        data: requestedIds(options).map(wire),
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const seen: { current: Map<number, AdminMedia> | undefined } = { current: undefined };
    function Probe() {
        seen.current = useMediaMapByIds(ids);
        return null;
    }
    const root = createRoot(document.createElement("div"));
    await act(async () => {
        root.render(
            <NextIntlClientProvider locale="fa" messages={{}}>
                <QueryClientProvider client={client}>
                    <Probe />
                </QueryClientProvider>
            </NextIntlClientProvider>,
        );
    });
    for (let tick = 0; tick < 20 && (seen.current?.size ?? 0) < new Set(ids).size; tick += 1) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 5));
        });
    }
    act(() => root.unmount());
    return seen.current;
}

describe("useMediaMapByIds", () => {
    it("reads 150 pictures in two requests of at most 100 and merges them", async () => {
        const ids = Array.from({ length: 150 }, (_, index) => 1000 + index);
        const rows = await lookup([...ids].reverse());
        expect(apiGet).toHaveBeenCalledTimes(2);
        const sizes = apiGet.mock.calls.map(([, options]) => requestedIds(options).length);
        expect(sizes).toEqual([100, 50]);
        expect([...(rows?.keys() ?? [])].sort((a, b) => a - b)).toEqual(ids);
    });

    it("reads a short list in one request, each id once", async () => {
        const rows = await lookup([1002, 1001, 1002]);
        expect(apiGet).toHaveBeenCalledTimes(1);
        expect(requestedIds(apiGet.mock.calls[0]![1])).toEqual([1001, 1002]);
        expect(rows?.get(1001)?.url).toBe("https://media.test/1001.webp");
    });
});

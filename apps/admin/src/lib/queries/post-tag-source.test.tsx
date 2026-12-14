import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TaxonomySource } from "#/components/business/taxonomy-field";
import { TestShop } from "#/test/shop-fixture";

/**
 * The editor's tag source: the first page of the shop's tags, plus the post's chosen tags that page
 * does not hold, fetched by id, so every chosen tag shows its name.
 */

const apiGet = vi.fn();
vi.mock("#/lib/queries/api-client", () => ({
    apiGet: (...args: unknown[]) => apiGet(...args),
    apiMutate: vi.fn(),
    proxyErrorStatus: () => null,
    setActiveShop: () => undefined,
    getActiveShop: () => null,
}));

const { usePostTagSource } = await import("./post-taxonomy");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const tag = (id: number) => ({ id, slug: `t-${id}`, name: { fa: `برچسب ${id}` }, post_count: 1 });
/** The shop's first page: tags 1–100. */
const FIRST_PAGE = Array.from({ length: 100 }, (_, index) => tag(index + 1));

type Query = { query: Record<string, unknown> };

afterEach(() => apiGet.mockReset());

async function source(selected: number[]): Promise<TaxonomySource> {
    apiGet.mockImplementation(async (_path: string, options: Query) => {
        const filter = options.query["filter[]"] as string[] | undefined;
        if (filter === undefined) return { data: FIRST_PAGE };
        const ids = [...filter.join(",").matchAll(/\d+/g)].map((match) => Number(match[0])).filter((id) => id > 100);
        return { data: ids.map(tag) };
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const seen: { current: TaxonomySource | null } = { current: null };
    function Probe() {
        seen.current = usePostTagSource(selected);
        return null;
    }
    const root = createRoot(document.createElement("div"));
    await act(async () => {
        root.render(
            <NextIntlClientProvider locale="fa" messages={{}}>
                <QueryClientProvider client={client}>
                    <TestShop>
                        <Probe />
                    </TestShop>
                </QueryClientProvider>
            </NextIntlClientProvider>,
        );
    });
    const want = new Set([...FIRST_PAGE.map((row) => row.id), ...selected]).size;
    for (let tick = 0; tick < 20 && (seen.current?.nodes.length ?? 0) < want; tick += 1) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 5));
        });
    }
    act(() => root.unmount());
    return seen.current!;
}

describe("usePostTagSource", () => {
    it("fetches chosen tags outside the first page by id and lists them by name", async () => {
        const tags = await source([3, 250, 777]);
        expect(apiGet).toHaveBeenCalledTimes(2);
        const byIds = apiGet.mock.calls.find(([, options]) => (options as Query).query["filter[]"] !== undefined)!;
        expect(String((byIds[1] as Query).query["filter[]"])).toContain("250");
        expect(String((byIds[1] as Query).query["filter[]"])).not.toContain(",3,");
        expect(tags.nodes.find((node) => node.id === 250)?.name).toBe("برچسب 250");
        expect(tags.nodes.find((node) => node.id === 777)?.name).toBe("برچسب 777");
        expect(tags.nodes).toHaveLength(102);
    });

    it("asks for nothing more when the first page holds every chosen tag", async () => {
        const tags = await source([1, 2]);
        expect(apiGet).toHaveBeenCalledTimes(1);
        expect(tags.nodes).toHaveLength(100);
    });
});

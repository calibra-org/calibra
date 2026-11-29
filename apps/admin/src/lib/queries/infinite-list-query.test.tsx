import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Paginated } from "#/lib/types";

import {
    flattenInfinitePages,
    INFINITE_LIST_MAX_PAGE_SIZE,
    type InfiniteListPageRequest,
    nextPageParam,
    patchInfiniteLists,
    useInfiniteListQuery,
} from "./infinite-list-query";

/** React only flushes `act` batches synchronously when this flag is set. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Row {
    id: number;
}

function page(pageNo: number, ids: number[], lastPage: number, total = lastPage * ids.length): Paginated<Row> {
    return { data: ids.map((id) => ({ id })), meta: { page: pageNo, limit: ids.length, total, lastPage } };
}

describe("nextPageParam", () => {
    it.each([
        { label: "first of three", last: page(1, [1, 2], 3), expected: 2 },
        { label: "middle page", last: page(2, [3, 4], 3), expected: 3 },
        { label: "last page", last: page(3, [5], 3), expected: undefined },
        { label: "single page", last: page(1, [1], 1), expected: undefined },
        { label: "empty page before lastPage", last: page(2, [], 5), expected: undefined },
    ])("$label → $expected", ({ last, expected }) => {
        expect(nextPageParam(last)).toBe(expected);
    });
});

describe("flattenInfinitePages", () => {
    it("keeps page order and drops ids repeated by a shifted offset", () => {
        const rows = flattenInfinitePages([page(1, [9, 8, 7], 2), page(2, [7, 6, 5], 2)], (row) => row.id);
        expect(rows.map((row) => row.id)).toEqual([9, 8, 7, 6, 5]);
    });
});

describe("patchInfiniteLists", () => {
    it("maps every page of every matching list, adjusts totals, and returns restorable snapshots", () => {
        const client = new QueryClient();
        const key = ["rows", { q: "a" }];
        const original = { pages: [page(1, [1, 2], 2, 4), page(2, [3, 4], 2, 4)], pageParams: [1, 2] };
        client.setQueryData(key, original);

        const snapshots = patchInfiniteLists<Row>(client, ["rows"], (rows) => rows.filter((row) => row.id !== 3), -1);

        const patched = client.getQueryData<typeof original>(key);
        expect(patched?.pages.flatMap((p) => p.data.map((row) => row.id))).toEqual([1, 2, 4]);
        expect(patched?.pages.map((p) => p.meta.total)).toEqual([3, 3]);
        expect(snapshots[0]?.[1]).toBe(original);
    });
});

/** Harness: mount the hook against a fake paginated endpoint and expose its latest result. */
type HookResult = ReturnType<typeof useInfiniteListQuery<Row>>;

let container: HTMLDivElement;
let root: Root;
let client: QueryClient;
let latest: HookResult | undefined;

beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    latest = undefined;
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    client.clear();
});

/** Fake endpoint: `total` rows for filter `q`, ids prefixed by the filter so lists never overlap. */
function makeEndpoint(totals: Record<string, number>) {
    return vi.fn(async (q: string, { page: pageNo, limit }: InfiniteListPageRequest): Promise<Paginated<Row>> => {
        const total = totals[q] ?? 0;
        const base = q === "b" ? 1000 : 0;
        const start = (pageNo - 1) * limit;
        const ids = Array.from({ length: Math.max(0, Math.min(limit, total - start)) }, (_, i) => base + start + i + 1);
        return page(pageNo, ids, Math.max(1, Math.ceil(total / limit)), total);
    });
}

interface ProbeProps {
    q: string;
    pageSize: number;
    endpoint: ReturnType<typeof makeEndpoint>;
    onResult: (result: HookResult) => void;
}

/** Renders the hook and reports every committed result to the test. */
function Probe({ q, pageSize, endpoint, onResult }: ProbeProps) {
    const result = useInfiniteListQuery<Row>({
        queryKey: ["rows", { q }],
        pageSize,
        getId: rowId,
        fetchPage: (request) => endpoint(q, request),
    });
    useEffect(() => onResult(result));
    return null;
}

const rowId = (row: Row) => row.id;

const recordResult = (result: HookResult) => {
    latest = result;
};

async function mount(q: string, pageSize: number, endpoint: ReturnType<typeof makeEndpoint>) {
    await act(async () => {
        root.render(
            <QueryClientProvider client={client}>
                <Probe q={q} pageSize={pageSize} endpoint={endpoint} onResult={recordResult} />
            </QueryClientProvider>,
        );
    });
}

async function flush() {
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

/** Click "Load more": fetch the next page, then let the re-render land. */
async function loadMore() {
    await act(async () => {
        await latest?.fetchNextPage();
    });
    await flush();
}

describe("useInfiniteListQuery", () => {
    it("loads more by requesting the next page with the same limit, then stops on the last page", async () => {
        const endpoint = makeEndpoint({ a: 5 });
        await mount("a", 2, endpoint);
        await flush();
        expect(latest?.items.map(rowId)).toEqual([1, 2]);
        expect(latest?.total).toBe(5);
        expect(latest?.hasNextPage).toBe(true);

        await loadMore();
        await loadMore();

        expect(endpoint.mock.calls.map(([, request]) => [request.page, request.limit])).toEqual([
            [1, 2],
            [2, 2],
            [3, 2],
        ]);
        expect(latest?.items.map(rowId)).toEqual([1, 2, 3, 4, 5]);
        expect(latest?.hasNextPage).toBe(false);
    });

    it("clamps the page size to the API maximum", async () => {
        const endpoint = makeEndpoint({ a: 1 });
        await mount("a", 500, endpoint);
        await flush();
        expect(endpoint.mock.calls[0]?.[1].limit).toBe(INFINITE_LIST_MAX_PAGE_SIZE);
    });

    it("restarts from page 1 on a key change while keeping the previous items as a placeholder", async () => {
        const endpoint = makeEndpoint({ a: 6, b: 3 });
        await mount("a", 2, endpoint);
        await flush();
        await loadMore();
        expect(latest?.items).toHaveLength(4);

        let release: () => void = () => undefined;
        endpoint.mockImplementationOnce(
            (_q, request) =>
                new Promise((resolve) => {
                    release = () => resolve(page(request.page, [1001, 1002], 2, 3));
                }),
        );
        await mount("b", 2, endpoint);

        expect(latest?.isPlaceholderData).toBe(true);
        expect(latest?.isFetchingNextPage).toBe(false);
        expect(latest?.items.map(rowId)).toEqual([1, 2, 3, 4]);

        await act(async () => release());
        await flush();

        expect(endpoint.mock.calls.at(-1)?.[1].page).toBe(1);
        expect(latest?.isPlaceholderData).toBe(false);
        expect(latest?.items.map(rowId)).toEqual([1001, 1002]);
        expect(latest?.total).toBe(3);
        expect(latest?.hasNextPage).toBe(true);
    });

    it("dedupes a row that an insert pushed from page 1 onto page 2", async () => {
        const endpoint = makeEndpoint({});
        endpoint.mockImplementationOnce(async () => page(1, [10, 9], 2, 4));
        endpoint.mockImplementationOnce(async () => page(2, [9, 8], 2, 4));
        await mount("a", 2, endpoint);
        await flush();
        await loadMore();
        expect(latest?.items.map(rowId)).toEqual([10, 9, 8]);
    });
});

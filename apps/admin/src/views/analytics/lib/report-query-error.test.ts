import { describe, expect, it, vi } from "vitest";

import { reportQueryError } from "./report-query-error";

const query = (over: Partial<Parameters<typeof reportQueryError>[0]> = {}) => ({
    isError: false,
    data: undefined as unknown,
    isFetching: false,
    refetch: vi.fn(async () => undefined),
    ...over,
});

describe("reportQueryError", () => {
    it("flags a failed load with nothing to show", () => {
        expect(reportQueryError(query({ isError: true })).isError).toBe(true);
    });

    it("keeps showing data that already loaded when a background refetch fails", () => {
        expect(reportQueryError(query({ isError: true, data: { totals: {} } })).isError).toBe(false);
    });

    it("is not an error while the query succeeds or is still pending", () => {
        expect(reportQueryError(query()).isError).toBe(false);
    });

    it("retries through refetch and reports the in-flight retry", () => {
        const q = query({ isError: true, isFetching: true });
        const props = reportQueryError(q);
        props.onRetry?.();
        expect(q.refetch).toHaveBeenCalledOnce();
        expect(props.isRetrying).toBe(true);
    });
});

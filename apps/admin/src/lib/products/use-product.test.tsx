import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

import type { AdminProductDetailView } from "#/lib/adapters/product-detail";

const apiGet = vi.fn();
vi.mock("#/lib/queries/api-client", () => ({ apiGet: (...args: unknown[]) => apiGet(...args) }));

const { useProduct } = await import("./queries");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * The product detail form resets whenever `useProduct().data` changes identity. A `select` that
 * re-ran the adapter on every render handed out a new object each time, and the page looped until
 * React gave up ("Maximum update depth exceeded"). The server-rendered view must come back as-is,
 * as the same object, across re-renders.
 */
describe("useProduct", () => {
    it("returns the server-rendered view unchanged and with a stable identity across re-renders", () => {
        const initial = { id: 873, type: "variable", sku: "SKU-873", regularPriceMinor: 1200 } as AdminProductDetailView;
        const seen: unknown[] = [];
        let bump: () => void = () => {};

        function Probe() {
            const [, setTick] = useState(0);
            bump = () => setTick((n) => n + 1);
            seen.push(useProduct(initial.id, { initialData: initial }).data);
            return null;
        }

        const root = createRoot(document.createElement("div"));
        act(() => {
            root.render(
                <QueryClientProvider client={new QueryClient()}>
                    <NextIntlClientProvider locale="fa" messages={{}}>
                        <Probe />
                    </NextIntlClientProvider>
                </QueryClientProvider>,
            );
        });
        for (let i = 0; i < 3; i += 1) act(() => bump());
        act(() => root.unmount());

        expect(seen.length).toBeGreaterThanOrEqual(4);
        for (const data of seen) expect(data).toBe(initial);
        expect(apiGet).not.toHaveBeenCalled();
    });
});

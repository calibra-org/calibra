import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { useHydrationSafe } from "./hydration-safe";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * The dashboard's queries are restored from IndexedDB in an effect, before a page behind a loading
 * boundary hydrates, so the browser's cache can hold numbers the server never rendered. The hook must
 * render the server's loading state during hydration (no mismatch) and the data right after.
 */
function Tile({ client }: { client: QueryClient }) {
    const query = useHydrationSafe(
        useQuery({ queryKey: ["dashboard", "summary"], queryFn: () => new Promise<number>(() => {}) }, client),
    );
    return <span>{query.isPending ? "loading" : `value ${query.data}`}</span>;
}

describe("useHydrationSafe", () => {
    it("hydrates over the server's loading state without a mismatch, then shows the cached data", () => {
        const html = renderToString(
            <QueryClientProvider client={new QueryClient()}>
                <Tile client={new QueryClient()} />
            </QueryClientProvider>,
        );
        expect(html).toContain("loading");

        const browserCache = new QueryClient();
        browserCache.setQueryData(["dashboard", "summary"], 42);
        const container = document.createElement("div");
        container.innerHTML = html;
        const onRecoverableError = vi.fn();

        act(() => {
            hydrateRoot(
                container,
                <QueryClientProvider client={browserCache}>
                    <Tile client={browserCache} />
                </QueryClientProvider>,
                { onRecoverableError },
            );
        });

        expect(onRecoverableError).not.toHaveBeenCalled();
        expect(container.textContent).toBe("value 42");
    });
});

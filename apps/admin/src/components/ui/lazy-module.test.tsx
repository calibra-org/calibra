import { lazyComponent } from "@raayti/panel-kit/lazy-module";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/** React only flushes `act` batches synchronously when this flag is set. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Placeholder() {
    return <span data-testid="placeholder" />;
}

function Chart({ label }: { label: string }) {
    return <span data-testid="chart">{label}</span>;
}

describe("lazyComponent", () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        container = document.createElement("div");
        document.body.append(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
    });

    it("renders the placeholder until the module arrives, then the component with its props", async () => {
        let resolve: (value: typeof Chart) => void = () => undefined;
        const load = () => new Promise<typeof Chart>((done) => (resolve = done));
        const LazyChart = lazyComponent(load, Placeholder);

        act(() => root.render(<LazyChart label="sales" />));
        expect(container.querySelector("[data-testid=placeholder]")).not.toBeNull();
        expect(container.querySelector("[data-testid=chart]")).toBeNull();

        await act(async () => resolve(Chart));
        expect(container.querySelector("[data-testid=chart]")?.textContent).toBe("sales");
        expect(container.querySelector("[data-testid=placeholder]")).toBeNull();
    });

    it("renders a module loaded before at once on the next mount", async () => {
        let calls = 0;
        const load = () => {
            calls += 1;
            return Promise.resolve(Chart);
        };
        const LazyChart = lazyComponent(load, Placeholder);

        await act(async () => root.render(<LazyChart label="first" />));
        expect(container.querySelector("[data-testid=chart]")?.textContent).toBe("first");
        act(() => root.render(<span />));

        act(() => root.render(<LazyChart label="again" />));
        expect(container.querySelector("[data-testid=chart]")?.textContent).toBe("again");
        expect(calls).toBe(1);
    });

    it("keeps the placeholder when the module fails to load", async () => {
        const LazyChart = lazyComponent<{ label: string }>(() => Promise.reject(new Error("chunk failed")), Placeholder);
        await act(async () => root.render(<LazyChart label="x" />));
        expect(container.querySelector("[data-testid=placeholder]")).not.toBeNull();
    });

    it("starts the import when defined with preload, before anything renders", async () => {
        let calls = 0;
        const load = () => {
            calls += 1;
            return Promise.resolve(Chart);
        };
        const LazyChart = lazyComponent(load, Placeholder, { preload: true });
        expect(calls).toBe(1);

        await act(async () => root.render(<LazyChart label="early" />));
        expect(container.querySelector("[data-testid=chart]")?.textContent).toBe("early");
        expect(calls).toBe(1);
    });
});

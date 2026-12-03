import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let pathname = "/dashboard";
vi.mock("#/lib/i18n/navigation", () => ({ usePathname: () => pathname }));

import { MainScrollReset } from "./main-scroll-reset";

/** React only flushes `act` batches synchronously when this flag is set. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let main: HTMLElement;
let root: Root;
let scrollTo: ReturnType<typeof vi.fn>;

beforeEach(() => {
    pathname = "/dashboard";
    main = document.createElement("main");
    scrollTo = vi.fn();
    main.scrollTo = scrollTo as unknown as typeof main.scrollTo;
    document.body.append(main);
    root = createRoot(main);
    act(() => root.render(<MainScrollReset />));
});

afterEach(() => {
    act(() => root.unmount());
    main.remove();
});

function navigate(next: string) {
    pathname = next;
    act(() => root.render(<MainScrollReset />));
}

describe("MainScrollReset", () => {
    it("scrolls <main> to the top when the pathname changes", () => {
        navigate("/orders");
        expect(scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: "instant" });
    });

    it("leaves the scroll alone on a same-path render", () => {
        navigate("/dashboard");
        expect(scrollTo).not.toHaveBeenCalled();
    });

    it("leaves the scroll alone on back / forward", () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
        navigate("/orders");
        expect(scrollTo).not.toHaveBeenCalled();
        navigate("/customers");
        expect(scrollTo).toHaveBeenCalledTimes(1);
    });
});

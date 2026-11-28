import { useContentAfterOpen } from "@calibra/panel-kit/motion";
import { act, createElement, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

declare global {
    var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

/** Every value the hook committed, commit by commit (discarded renders don't count). */
let seen: boolean[] = [];

function Probe({ open }: { open: boolean }) {
    const ready = useContentAfterOpen(open);
    useLayoutEffect(() => {
        seen.push(ready);
    });
    return null;
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    seen = [];
    container = document.createElement("div");
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
});

describe("useContentAfterOpen", () => {
    it("is ready straight away when mounted open", () => {
        act(() => root.render(createElement(Probe, { open: true })));
        expect(seen.every(Boolean)).toBe(true);
    });

    it("holds the content back for the opening render, then releases them", () => {
        act(() => root.render(createElement(Probe, { open: false })));
        seen = [];
        act(() => root.render(createElement(Probe, { open: true })));
        expect(seen[0]).toBe(false);
        expect(seen.at(-1)).toBe(true);
    });

    it("keeps the content while closing so the exit animation shows them", () => {
        act(() => root.render(createElement(Probe, { open: true })));
        seen = [];
        act(() => root.render(createElement(Probe, { open: false })));
        expect(seen).not.toContain(false);
    });

    it("holds the content back again on every re-open", () => {
        act(() => root.render(createElement(Probe, { open: true })));
        act(() => root.render(createElement(Probe, { open: false })));
        seen = [];
        act(() => root.render(createElement(Probe, { open: true })));
        expect(seen[0]).toBe(false);
        expect(seen.at(-1)).toBe(true);
    });
});

import { useDialogTarget, useEnterAnimatedOpen, useFrozenWhileClosing } from "@calibra/panel-kit/motion";
import { act, createElement as h } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** React only flushes `act` batches synchronously when this flag is set. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let frames: FrameRequestCallback[] = [];
let container: HTMLDivElement;
let root: Root | null = null;

/** Run every queued animation frame, as the browser would on its next paint. */
function flushFrame() {
    const queued = frames;
    frames = [];
    for (const callback of queued) callback(performance.now());
}

beforeEach(() => {
    frames = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
    vi.stubGlobal("cancelAnimationFrame", (id: number) => {
        frames[id - 1] = () => undefined;
    });
    container = document.createElement("div");
    document.body.append(container);
});

afterEach(() => {
    act(() => root?.unmount());
    root = null;
    container.remove();
    vi.unstubAllGlobals();
});

function OpenProbe({ open, seen }: { open: boolean | undefined; seen: Array<boolean | undefined> }) {
    const effective = useEnterAnimatedOpen(open);
    seen.push(effective);
    return h("span", { "data-open": String(effective) });
}

function rendered(): string | null {
    return container.querySelector("span")?.getAttribute("data-open") ?? null;
}

describe("useEnterAnimatedOpen", () => {
    it("renders a root that mounts open as closed for one frame, then opens it", () => {
        const seen: Array<boolean | undefined> = [];
        root = createRoot(container);
        act(() => root?.render(h(OpenProbe, { open: true, seen: seen })));
        expect(rendered()).toBe("false");

        act(() => flushFrame());
        expect(rendered()).toBe("true");
        expect(seen[0]).toBe(false);
    });

    it("passes a closed mount and a later open straight through", () => {
        const seen: Array<boolean | undefined> = [];
        root = createRoot(container);
        act(() => root?.render(h(OpenProbe, { open: false, seen: seen })));
        expect(rendered()).toBe("false");
        expect(frames).toHaveLength(0);

        act(() => root?.render(h(OpenProbe, { open: true, seen: seen })));
        expect(rendered()).toBe("true");
    });

    it("leaves uncontrolled roots alone", () => {
        root = createRoot(container);
        act(() => root?.render(h(OpenProbe, { open: undefined, seen: [] })));
        expect(rendered()).toBe("undefined");
        expect(frames).toHaveLength(0);
    });

    it("hydrates a server-rendered open root open, without a mismatch", () => {
        const html = renderToString(h(OpenProbe, { open: true, seen: [] }));
        expect(html).toContain('data-open="true"');
        container.innerHTML = html;

        const onRecoverableError = vi.fn();
        act(() => {
            root = hydrateRoot(container, h(OpenProbe, { open: true, seen: [] }), { onRecoverableError });
        });
        expect(rendered()).toBe("true");
        expect(frames).toHaveLength(0);
        expect(onRecoverableError).not.toHaveBeenCalled();
    });
});

function FrozenProbe({ value, open }: { value: string | null; open: boolean }) {
    const shown = useFrozenWhileClosing(value, open);
    return h("span", { "data-open": shown ?? "null" });
}

describe("useFrozenWhileClosing", () => {
    it("keeps the last open value once closed, and follows the value while open", () => {
        root = createRoot(container);
        act(() => root?.render(h(FrozenProbe, { value: "a", open: true })));
        expect(rendered()).toBe("a");

        act(() => root?.render(h(FrozenProbe, { value: "b", open: true })));
        expect(rendered()).toBe("b");

        act(() => root?.render(h(FrozenProbe, { value: null, open: false })));
        expect(rendered()).toBe("b");

        act(() => root?.render(h(FrozenProbe, { value: "c", open: true })));
        expect(rendered()).toBe("c");
    });
});

function TargetProbe({ target }: { target: string | null }) {
    const dialog = useDialogTarget(target);
    return h("span", { "data-open": String(dialog.open), "data-value": String(dialog.value), "data-key": String(dialog.key) });
}

function target(): { open: string | null; value: string | null; key: string | null } {
    const span = container.querySelector("span");
    return {
        open: span?.getAttribute("data-open") ?? null,
        value: span?.getAttribute("data-value") ?? null,
        key: span?.getAttribute("data-key") ?? null,
    };
}

describe("useDialogTarget", () => {
    it("has no value before the first open", () => {
        root = createRoot(container);
        act(() => root?.render(h(TargetProbe, { target: null })));
        expect(target()).toEqual({ open: "false", value: "null", key: "0" });
    });

    it("keeps the last target while closing and bumps the key once per opening", () => {
        root = createRoot(container);
        act(() => root?.render(h(TargetProbe, { target: "row-1" })));
        expect(target()).toEqual({ open: "true", value: "row-1", key: "1" });

        act(() => root?.render(h(TargetProbe, { target: null })));
        expect(target()).toEqual({ open: "false", value: "row-1", key: "1" });

        act(() => root?.render(h(TargetProbe, { target: "row-1" })));
        expect(target()).toEqual({ open: "true", value: "row-1", key: "2" });
    });

    it("follows a target swapped while open without remounting the form", () => {
        root = createRoot(container);
        act(() => root?.render(h(TargetProbe, { target: "row-1" })));
        act(() => root?.render(h(TargetProbe, { target: "row-2" })));
        expect(target()).toEqual({ open: "true", value: "row-2", key: "1" });
    });
});

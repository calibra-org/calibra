import { OverlayTarget, useOverlayTarget } from "@calibra/panel-kit/motion";
import { act, createElement as h, useEffect, useState } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** React only flushes `act` batches synchronously when this flag is set. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Row {
    id: number;
    name: string;
}

let container: HTMLDivElement;
let root: Root | null = null;
let mounts: number;

beforeEach(() => {
    mounts = 0;
    container = document.createElement("div");
    document.body.append(container);
});

afterEach(() => {
    act(() => root?.unmount());
    root = null;
    container.remove();
});

/**
 * Stands in for a dialog with a form: `seed` is captured once per mount (like `useForm` defaults),
 * and every mount is counted so a remount on close shows up as a second mount.
 */
function FormProbe({ row, open }: { row: Row; open: boolean }) {
    const [seed] = useState(row.name);
    useEffect(() => {
        mounts += 1;
    }, []);
    return h("span", { "data-open": String(open), "data-name": row.name, "data-seed": seed });
}

function Harness({ target, keyed = true }: { target: Row | null; keyed?: boolean }) {
    return h(OverlayTarget<Row>, {
        target,
        identity: keyed ? (row) => row.id : undefined,
        children: (row, { open }) => h(FormProbe, { row, open }),
    });
}

function shown(): { open: string | null; name: string | null; seed: string | null } | null {
    const span = container.querySelector("span");
    if (span === null) return null;
    return {
        open: span.getAttribute("data-open"),
        name: span.getAttribute("data-name"),
        seed: span.getAttribute("data-seed"),
    };
}

const first: Row = { id: 1, name: "Standard" };
const second: Row = { id: 2, name: "Reduced" };

function render(node: ReturnType<typeof h>) {
    act(() => {
        root ??= createRoot(container);
        root.render(node);
    });
}

describe("OverlayTarget", () => {
    it("renders nothing before the first open", () => {
        render(h(Harness, { target: null }));
        expect(container.innerHTML).toBe("");
        expect(mounts).toBe(0);
    });

    it("stays mounted with the last value while closing, without remounting", () => {
        render(h(Harness, { target: first }));
        expect(shown()).toEqual({ open: "true", name: "Standard", seed: "Standard" });
        expect(mounts).toBe(1);

        render(h(Harness, { target: null }));
        expect(shown()).toEqual({ open: "false", name: "Standard", seed: "Standard" });
        expect(mounts).toBe(1);
    });

    it("remounts when the target identity changes while open", () => {
        render(h(Harness, { target: first }));
        render(h(Harness, { target: second }));
        expect(shown()).toEqual({ open: "true", name: "Reduced", seed: "Reduced" });
        expect(mounts).toBe(2);

        render(h(Harness, { target: null }));
        expect(shown()).toEqual({ open: "false", name: "Reduced", seed: "Reduced" });
        expect(mounts).toBe(2);
    });

    it("keeps the form when a target without identity is swapped while open", () => {
        render(h(Harness, { target: first, keyed: false }));
        render(h(Harness, { target: second, keyed: false }));
        expect(shown()).toEqual({ open: "true", name: "Reduced", seed: "Standard" });
        expect(mounts).toBe(1);
    });

    it("remounts exactly once when the same target reopens, re-seeding the form", () => {
        render(h(Harness, { target: first }));
        render(h(Harness, { target: null }));
        render(h(Harness, { target: { ...first, name: "Edited" } }));
        expect(shown()).toEqual({ open: "true", name: "Edited", seed: "Edited" });
        expect(mounts).toBe(2);

        render(h(Harness, { target: { ...first, name: "Edited" } }));
        expect(mounts).toBe(2);
    });

    it("hydrates a server-rendered open target without a mismatch", () => {
        const html = renderToString(h(Harness, { target: first }));
        expect(html).toContain('data-open="true"');
        container.innerHTML = html;

        const onRecoverableError = vi.fn();
        act(() => {
            root = hydrateRoot(container, h(Harness, { target: first }), { onRecoverableError });
        });
        expect(shown()).toEqual({ open: "true", name: "Standard", seed: "Standard" });
        expect(onRecoverableError).not.toHaveBeenCalled();
    });

    it("hydrates a closed target as empty markup", () => {
        expect(renderToString(h(Harness, { target: null }))).toBe("");
    });
});

function HookProbe({ target }: { target: Row | null }) {
    const overlay = useOverlayTarget(target, (row) => row.id);
    return h("span", { "data-key": overlay?.key ?? "none", "data-open": String(overlay?.open ?? null) });
}

describe("useOverlayTarget", () => {
    it("derives its key from the frozen target only", () => {
        const key = () => container.querySelector("span")?.getAttribute("data-key");
        render(h(HookProbe, { target: null }));
        expect(key()).toBe("none");

        render(h(HookProbe, { target: first }));
        const opened = key();
        render(h(HookProbe, { target: null }));
        expect(key()).toBe(opened);

        render(h(HookProbe, { target: first }));
        expect(key()).not.toBe(opened);
    });
});

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isRowControlClick } from "#/lib/row-click";

import { DataTable } from "./DataTable";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};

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

describe("DataTable onRowOpen", () => {
    it("opens the row on a click anywhere but its own controls", () => {
        const open = vi.fn();
        const edit = vi.fn();
        act(() =>
            root.render(
                <DataTable<{ id: number; name: string }>
                    columns={[
                        { id: "name", header: "Name", cell: (row) => <span data-testid={`name-${row.id}`}>{row.name}</span> },
                        {
                            id: "actions",
                            header: "",
                            cell: (row) => (
                                <button type="button" data-testid={`edit-${row.id}`} onClick={() => edit(row.id)}>
                                    edit
                                </button>
                            ),
                        },
                    ]}
                    rows={[
                        { id: 1, name: "Tehran" },
                        { id: 2, name: "Shiraz" },
                    ]}
                    getRowKey={(row) => row.id}
                    emptyState="—"
                    onRowOpen={(row) => open(row.id)}
                />,
            ),
        );
        act(() => container.querySelector<HTMLElement>('[data-testid="name-2"]')?.click());
        expect(open).toHaveBeenCalledWith(2);
        act(() => container.querySelector<HTMLElement>('[data-testid="edit-1"]')?.click());
        expect(edit).toHaveBeenCalledWith(1);
        expect(open).toHaveBeenCalledTimes(1);
        expect(container.querySelector("tbody tr")?.className).toContain("cursor-pointer");
    });

    it("treats buttons, links, inputs and switches as the row's own controls", () => {
        const host = document.createElement("div");
        host.innerHTML = `<a href="#"><span id="in-link">x</span></a><span role="switch" id="sw"></span><span id="plain">y</span>`;
        expect(isRowControlClick(host.querySelector("#in-link"))).toBe(true);
        expect(isRowControlClick(host.querySelector("#sw"))).toBe(true);
        expect(isRowControlClick(host.querySelector("#plain"))).toBe(false);
        expect(isRowControlClick(null)).toBe(false);
    });
});

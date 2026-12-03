import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DataTable, rowIndexFromClick } from "./DataTable";

/** React only flushes `act` batches synchronously when this flag is set. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};

interface Row {
    id: number;
    name: string;
}

const ROWS: Row[] = [
    { id: 1, name: "یک" },
    { id: 2, name: "دو" },
];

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

function render(onRowOpen: (row: Row) => void) {
    act(() =>
        root.render(
            <DataTable<Row>
                rows={ROWS}
                getRowKey={(row) => row.id}
                emptyState="—"
                onRowOpen={onRowOpen}
                columns={[
                    { id: "name", header: "Name", cell: (row) => <span data-testid={`name-${row.id}`}>{row.name}</span> },
                    {
                        id: "actions",
                        header: "",
                        cell: (row) => (
                            <button type="button" data-testid={`edit-${row.id}`}>
                                edit
                            </button>
                        ),
                    },
                ]}
            />,
        ),
    );
}

describe("DataTable onRowOpen", () => {
    it("opens the clicked row from anywhere in it", () => {
        const onRowOpen = vi.fn();
        render(onRowOpen);
        act(() => container.querySelector<HTMLElement>('[data-testid="name-2"]')?.click());
        expect(onRowOpen).toHaveBeenCalledWith(ROWS[1]);
    });

    it("leaves clicks on a control in the row alone", () => {
        const onRowOpen = vi.fn();
        render(onRowOpen);
        act(() => container.querySelector<HTMLElement>('[data-testid="edit-1"]')?.click());
        expect(onRowOpen).not.toHaveBeenCalled();
    });

    it("ignores clicks outside the body rows", () => {
        expect(rowIndexFromClick(null)).toBeNull();
        const th = document.createElement("th");
        expect(rowIndexFromClick(th)).toBeNull();
    });
});

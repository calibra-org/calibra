import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

import type { TreeNode, TreeReorderRequest } from "./tree-model";
import { type SortableTreeApi, useSortableTree } from "./use-sortable-tree";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const node = (id: number, parentId: number | null): TreeNode => ({ id, parentId });

/** Tree: 1 (child 3), 2. */
const ROWS: readonly TreeNode[] = [node(1, null), node(2, null), node(3, 1)];

/**
 * Mounts the hook the way the post categories screen does: no seed, the query's rows arriving as
 * `serverRows` once loaded.
 */
function mount(onMove?: (request: TreeReorderRequest) => Promise<unknown>) {
    const handle: { current: SortableTreeApi<TreeNode> | null } = { current: null };
    function Probe({ serverRows }: { serverRows: readonly TreeNode[] | undefined }) {
        handle.current = useSortableTree<TreeNode>({ initialRows: [], serverRows, direction: "rtl", maxDepth: 2, onMove });
        return null;
    }
    const root = createRoot(document.createElement("div"));
    const render = (serverRows: readonly TreeNode[] | undefined) => act(() => root.render(<Probe serverRows={serverRows} />));
    return { handle, render, unmount: () => act(() => root.unmount()) };
}

const visibleIds = (api: SortableTreeApi<TreeNode> | null) => api?.flatRows.map((row) => row.item.id);

describe("useSortableTree with server rows", () => {
    it("opens the top level when the first server rows arrive after mount, as a seed would", () => {
        const { handle, render, unmount } = mount();
        render(undefined);
        expect(visibleIds(handle.current)).toEqual([]);
        render(ROWS);
        expect(visibleIds(handle.current)).toEqual([1, 3, 2]);
        unmount();
    });

    it("keeps the operator's expand state across a later server snapshot", () => {
        const { handle, render, unmount } = mount();
        render(ROWS);
        act(() => handle.current!.collapseAll());
        render([...ROWS]);
        expect(visibleIds(handle.current)).toEqual([1, 2]);
        unmount();
    });

    it("persists a keyboard move once, and puts the rows back when the write fails", async () => {
        let reject: (error: Error) => void = () => undefined;
        const onMove = vi.fn(
            () =>
                new Promise((_, fail) => {
                    reject = fail;
                }),
        );
        const { handle, render, unmount } = mount(onMove);
        render(ROWS);
        act(() => {
            expect(handle.current!.moveByKeyboard(2, "up")).toBe(true);
        });
        expect(onMove).toHaveBeenCalledWith({ parent_id: null, ids: [2, 1] });
        expect(visibleIds(handle.current)).toEqual([2, 1, 3]);
        await act(async () => reject(new Error("refused")));
        expect(visibleIds(handle.current)).toEqual([1, 3, 2]);
        unmount();
    });

    it("refuses a move that cannot happen without writing", () => {
        const onMove = vi.fn(() => Promise.resolve());
        const { handle, render, unmount } = mount(onMove);
        render(ROWS);
        act(() => {
            expect(handle.current!.moveByKeyboard(1, "up")).toBe(false);
            expect(handle.current!.moveByKeyboard(1, "outdent")).toBe(false);
        });
        expect(onMove).not.toHaveBeenCalled();
        unmount();
    });
});

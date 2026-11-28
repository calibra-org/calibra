"use client";

import { useEffect } from "react";

export interface ProductsListShortcutsOptions {
    enabled?: boolean;
    onFocusSearch: () => void;
    onNew: () => void;
    onRefresh: () => void;
    onOpenShortcuts: () => void;
    onClearSelection: () => void;
    /** `Shift+A` — select every row on the current page. */
    onSelectAll: () => void;
    /** `Delete` — trash the selected rows (the handler confirms first). */
    onDeleteSelected: () => void;
}

/**
 * Page-level keyboard shortcuts for the products list. Bindings ignore input/textarea targets so
 * the operator can type in the search box without triggering them. Row-level keys (`j` / `k`,
 * `x`, `e` / `q`, `d`, `Enter`) act on the focused row and are owned by the DataTable's row-focus
 * layer (`rowShortcuts`).
 */
export function useProductsListShortcuts({
    enabled = true,
    onFocusSearch,
    onNew,
    onRefresh,
    onOpenShortcuts,
    onClearSelection,
    onSelectAll,
    onDeleteSelected,
}: ProductsListShortcutsOptions): void {
    useEffect(() => {
        if (!enabled) return;
        const handler = (event: KeyboardEvent) => {
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            const target = event.target as HTMLElement | null;
            if (target !== null) {
                const tag = target.tagName.toLowerCase();
                if (tag === "input" || tag === "textarea" || tag === "select") return;
                if (target.isContentEditable) return;
                /** Keys pressed inside an open dialog / sheet belong to it, not to the list behind. */
                if (target.closest('[role="dialog"], [role="alertdialog"]') !== null) return;
            }
            if (event.key === "/") {
                event.preventDefault();
                onFocusSearch();
                return;
            }
            if (event.key === "?") {
                event.preventDefault();
                onOpenShortcuts();
                return;
            }
            if (event.key === "n") {
                event.preventDefault();
                onNew();
                return;
            }
            if (event.key === "r") {
                event.preventDefault();
                onRefresh();
                return;
            }
            if (event.key === "A" && event.shiftKey) {
                event.preventDefault();
                onSelectAll();
                return;
            }
            if (event.key === "Delete") {
                event.preventDefault();
                onDeleteSelected();
                return;
            }
            if (event.key === "Escape") {
                onClearSelection();
            }
        };
        window.addEventListener("keydown", handler);
        return () => window.removeEventListener("keydown", handler);
    }, [enabled, onFocusSearch, onNew, onRefresh, onOpenShortcuts, onClearSelection, onSelectAll, onDeleteSelected]);
}

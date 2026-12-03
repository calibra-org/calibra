"use client";

import { useState } from "react";

import { defineSheet, type SheetShellProps, sheetParams, StackedSheet } from "#/lib/sheets";
import { MD_UP_QUERY, useMediaQuery } from "#/lib/use-media-query";
import { cn } from "#/lib/utils";

/**
 * Beside the table on a wide screen, up from the bottom on a phone. Focus starts on the name and
 * returns to the product's row (when the list is on screen) on close.
 */
function QuickEditShell({ sheet, children }: SheetShellProps<{ id: number }>) {
    const isWide = useMediaQuery(MD_UP_QUERY);
    /** The params clear the moment the layer closes; the focus target is read after that. */
    const [lastId, setLastId] = useState<number | null>(null);
    if (sheet.params !== null && sheet.params.id !== lastId) setLastId(sheet.params.id);
    return (
        <StackedSheet
            open={sheet.isOpen}
            onOpenChange={(next) => {
                if (!next) sheet.close();
            }}
            side={isWide ? "end" : "bottom"}
            size="lg"
            withCloseButton={false}
            initialFocus={() => document.getElementById("qe-name")}
            finalFocus={() => document.querySelector<HTMLElement>(`tr[data-row-id="${lastId}"]`) ?? true}
            className={cn("overflow-hidden p-0", !isWide && "max-h-[92dvh] rounded-t-xl")}
        >
            {children}
        </StackedSheet>
    );
}

/**
 * `?sheets=products.quick-edit~<productId>`: «ویرایش سریع», the frequent 80% of a product in a record
 * sheet. Page-scoped: the products list mounts its host (a row opens it) and so does the reviews page
 * (a review sheet stacks its product on top).
 */
export const quickEditSheet = defineSheet({
    id: "products.quick-edit",
    params: sheetParams.id(),
    scope: "page",
    load: () => import("./quick-edit-sheet"),
    exportName: "QuickEditSheet",
    shell: QuickEditShell,
});

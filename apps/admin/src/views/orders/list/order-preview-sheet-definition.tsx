"use client";

import { defineSheet, type SheetShellProps, StackedSheet } from "#/lib/sheets";

/** Shell for the order preview: a 36rem flush panel whose content owns the header, tabs and footer. */
function OrderPreviewShell({ sheet, children }: SheetShellProps) {
    return (
        <StackedSheet
            open={sheet.isOpen}
            onOpenChange={(next) => {
                if (!next) sheet.close();
            }}
            width="36rem"
            withCloseButton={false}
            className="overflow-hidden p-0"
        >
            {children}
        </StackedSheet>
    );
}

/** `?sheets=orders.preview~<orderId>` — the quick preview opened from an orders-list row. */
export const orderPreviewSheet = defineSheet({
    id: "orders.preview",
    load: () => import("./quick-preview-drawer"),
    exportName: "QuickPreviewDrawer",
    Shell: OrderPreviewShell,
});

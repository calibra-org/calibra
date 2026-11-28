"use client";

import { defineSheet, type SheetShellProps, StackedSheet } from "#/lib/sheets";

/** Shell for the new-customer form: a padded 32rem column; the form owns its header and footer. */
function NewCustomerShell({ sheet, children }: SheetShellProps) {
    return (
        <StackedSheet
            open={sheet.isOpen}
            onOpenChange={(next) => {
                if (!next) sheet.close();
            }}
            size="xl"
            className="gap-4 overflow-y-auto p-6"
        >
            {children}
        </StackedSheet>
    );
}

/** `?sheets=customers.create~new` — the create-customer form. */
export const newCustomerSheet = defineSheet({
    id: "customers.create",
    load: () => import("./new-customer-sheet"),
    exportName: "NewCustomerSheet",
    Shell: NewCustomerShell,
});

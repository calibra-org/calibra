"use client";

import { defineSheet, type SheetShellProps, StackedSheet } from "#/lib/sheets";

/** Shell for the taxonomy detail: a 28rem panel; the inspector form inside owns its own close action. */
function TaxonomyDetailShell({ sheet, children }: SheetShellProps) {
    return (
        <StackedSheet
            open={sheet.isOpen}
            onOpenChange={(next) => {
                if (!next) sheet.close();
            }}
            size="lg"
            withCloseButton={false}
        >
            {children}
        </StackedSheet>
    );
}

/** `?sheets=taxonomy.detail~<kind>:<id>` — the editable brand / category / tag detail. */
export const taxonomyDetailSheet = defineSheet({
    id: "taxonomy.detail",
    load: () => import("./taxonomy-detail-sheet"),
    exportName: "TaxonomyDetailSheet",
    Shell: TaxonomyDetailShell,
});

"use client";

import { type ComponentType, Suspense } from "react";

import type { SheetId } from "#/lib/sheets";
import { newCustomerSheet } from "#/views/customers/list/new-customer-sheet-definition";
import { orderPreviewSheet } from "#/views/orders/list/order-preview-sheet-definition";
import { taxonomyDetailSheet } from "#/views/products/_taxonomy-shared/taxonomy-detail-sheet-definition";

/**
 * Every stacked sheet's Host, keyed by id. Typed as a full `Record<SheetId, …>` so adding an id to
 * `SHEET_IDS` without mounting its host is a compile error.
 */
const HOSTS: Record<SheetId, ComponentType> = {
    "orders.preview": orderPreviewSheet.Host,
    "taxonomy.detail": taxonomyDetailSheet.Host,
    "customers.create": newCustomerSheet.Host,
};

/**
 * Mounts every `?sheets=` host permanently inside the authenticated shell (within the `NuqsAdapter`).
 * Hosts must exist before their sheet opens so Base UI can play the enter animation; a closed host
 * renders no DOM and loads no code, so this costs nothing until a sheet is opened. Because the hosts
 * live at the layout level, a sheet survives client navigations that keep its param, restores from a
 * refresh or pasted URL, and can be stacked on top of any other sheet.
 */
export function SheetsHost() {
    /** The hosts read `useSearchParams` (via nuqs); the boundary keeps that from opting a route out of static rendering. */
    return (
        <Suspense fallback={null}>
            {(Object.keys(HOSTS) as SheetId[]).map((id) => {
                const Host = HOSTS[id];
                return <Host key={id} />;
            })}
        </Suspense>
    );
}

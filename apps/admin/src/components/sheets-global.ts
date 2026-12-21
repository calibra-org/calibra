import { newCustomerSheet } from "#/views/customers/list/new-customer-sheet-definition";
import { orderPreviewSheet } from "#/views/orders/list/order-preview-sheet-definition";
import { taxonomyDetailSheet } from "#/views/products/_taxonomy-shared/taxonomy-detail-sheet-definition";
import { newTicketSheet } from "#/views/support/new/new-ticket-sheet-definition";

/**
 * The global sheets: the ones that must open over ANY page (a notification, the command palette, a
 * taxonomy chip in any form). `SheetsHost` mounts them in the authenticated layout, so their message
 * namespaces ship with the shell; keep this list short; every other sheet is page-scoped and mounted
 * by the pages that open it. Kept apart from the full catalog so the layout never imports a
 * page-scoped sheet (or its namespaces).
 */
export const GLOBAL_SHEETS = [orderPreviewSheet, taxonomyDetailSheet, newCustomerSheet, newTicketSheet] as const;

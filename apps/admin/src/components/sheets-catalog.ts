import type { DefinedSheet, SheetId } from "#/lib/sheets";
import { couponExpirySheet, couponTestSheet } from "#/views/coupons/dialogs/coupon-sheets-definition";
import { newCustomerSheet } from "#/views/customers/list/new-customer-sheet-definition";
import { bulkDealSheet, dealSheet } from "#/views/marketing/deals/deal-sheet-definition";
import { mediaSheet } from "#/views/media/media-sheet-definition";
import { orderPreviewSheet } from "#/views/orders/list/order-preview-sheet-definition";
import { orderPdfSheet } from "#/views/orders/pdf/sheet-definition";
import { postCategorySheet } from "#/views/posts/categories/category-sheet-definition";
import { postCommentSheet } from "#/views/posts/comments/comment-sheet-definition";
import { postVersionsSheet } from "#/views/posts/editor/versions-sheet-definition";
import { postTagSheet } from "#/views/posts/tags/tag-sheet-definition";
import { taxonomyDetailSheet } from "#/views/products/_taxonomy-shared/taxonomy-detail-sheet-definition";
import { choicesSheet, versionSheet } from "#/views/products/detail/cards/version-sheets-definition";
import { quickEditSheet } from "#/views/products/list/quick-edit/quick-edit-sheet-definition";
import { reviewDetailSheet } from "#/views/products/reviews/review-detail-sheet-definition";
import {
    salesInvoicePdfSheet,
    salesInvoiceSendSheet,
    salesInvoiceVersionSheet,
} from "#/views/sales-invoices/shared/sheets-definition";
import { recsExplainSheet, recsHeadlineSheet } from "#/views/settings/recommendations/recs-sheets-definition";
import { shippingMethodSheet } from "#/views/store-config/shipping/shipping-method-sheet-definition";

/** Any defined sheet, whatever its params and host props. */
// oxlint-disable-next-line typescript/no-explicit-any -- a heterogeneous registry: each entry keeps its own params and host props
export type AnySheet = DefinedSheet<SheetId, any, any>;

/**
 * Every sheet definition, keyed by id. Typed as a full `Record<SheetId, …>`, so declaring an id in
 * `SHEET_IDS` without registering its definition here is a compile error. `SheetsHost` mounts the
 * `global` ones; each `page` one is mounted by its page. `sheets-catalog.test.tsx` round-trips every
 * entry through the codec and renders its not-found state.
 */
export const SHEETS: Record<SheetId, AnySheet> = {
    "orders.preview": orderPreviewSheet,
    "orders.pdf": orderPdfSheet,
    "taxonomy.detail": taxonomyDetailSheet,
    "customers.create": newCustomerSheet,
    "deals.detail": dealSheet,
    "deals.bulk": bulkDealSheet,
    "coupons.test": couponTestSheet,
    "coupons.expiry": couponExpirySheet,
    "sales-invoices.send": salesInvoiceSendSheet,
    "sales-invoices.version": salesInvoiceVersionSheet,
    "sales-invoices.pdf": salesInvoicePdfSheet,
    "products.quick-edit": quickEditSheet,
    "products.choices": choicesSheet,
    "products.version": versionSheet,
    "reviews.detail": reviewDetailSheet,
    "shipping.method": shippingMethodSheet,
    "media.detail": mediaSheet,
    "recommendations.explain": recsExplainSheet,
    "recommendations.headline": recsHeadlineSheet,
    "posts.versions": postVersionsSheet,
    "posts.category": postCategorySheet,
    "posts.tag": postTagSheet,
    "posts.comment": postCommentSheet,
};

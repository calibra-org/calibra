import SalesInvoice from "#models/sales_invoice";
import type { PaymentReturn } from "#services/payments/payment_return_resolvers";
import { revealLinkToken, salesInvoiceLinkUrl, salesInvoiceOrigin } from "#services/sales_invoices/links";

/**
 * The document's own page after the PSP (`docs/invoices.md` §4.7):
 * `<storefront>/i/<token>?payment=success|failed|pending&reason=<code>`. `null` when the stored link no
 * longer decrypts; the shopper then lands on the shop's normal return page.
 */
export async function salesInvoiceReturnUrl(orderId: number, result: PaymentReturn): Promise<string | null> {
    const invoice = await SalesInvoice.query().where("order_id", orderId).first();
    const token = revealLinkToken(invoice?.tokenCiphertext ?? null);
    if (token === null) return null;
    const url = new URL(salesInvoiceLinkUrl(await salesInvoiceOrigin(), token));
    url.searchParams.set("payment", result.outcome);
    if (result.reason !== null) url.searchParams.set("reason", result.reason);
    return url.toString();
}

"use server";

import { type ActionResult, fail, ok } from "#/actions/result";
import { type AddressDraft, addressPayload } from "#/lib/address";
import { apiServer } from "#/lib/api";
import type { SalesInvoicePayResult } from "#/lib/sales-invoice/view-state";

/**
 * A sales invoice through its payable link (docs/invoices.md §5.3). The token is the only credential, so
 * every call carries the shopper's IP: the API limits guesses and pay clicks per person, not per server.
 */

/** Save the delivery address the shop left for the customer. It is filled once; the shop changes it afterwards. */
export async function saveSalesInvoiceAddress(token: string, draft: AddressDraft): Promise<ActionResult> {
    const address = addressPayload(draft);
    try {
        const api = await apiServer({ client: "ip" });
        await api.storefront.POST("/api/v1/storefront/sales-invoices/{token}/address", {
            params: { path: { token } },
            body: {
                first_name: address.first_name,
                last_name: address.last_name,
                phone: address.phone,
                region_id: address.region_id,
                city: address.city ?? "",
                address_line_1: address.address_line_1,
                plaque: address.plaque,
                unit: address.unit,
                postcode: address.postcode,
                country: address.country,
            },
        });
        return ok(undefined);
    } catch (error) {
        return fail(error, "payment");
    }
}

/**
 * Start (or, with the same key, replay) the payment. Outcomes the shop must keep, such as a sold-out row
 * or a gateway that would not open, come back as data; refusals as a translated failure with their code.
 */
export async function paySalesInvoice(
    token: string,
    input: { gatewayId: number; expectedVersion: number; idempotencyKey: string },
): Promise<ActionResult<SalesInvoicePayResult>> {
    try {
        const api = await apiServer({ client: "ip" });
        const { data } = await api.storefront.POST("/api/v1/storefront/sales-invoices/{token}/pay", {
            params: { path: { token }, header: { "Idempotency-Key": input.idempotencyKey.slice(0, 64) } },
            body: { payment_gateway_id: input.gatewayId, expected_version: input.expectedVersion },
        });
        return ok(data!.data);
    } catch (error) {
        return fail(error, "payment");
    }
}

/**
 * Tell the shop its customer opened the document. Called once per version from the browser, after the page is up, with
 * the browser's own user agent, so a messenger building a preview never counts. Never fails the page.
 */
export async function recordSalesInvoiceView(token: string, version: number): Promise<void> {
    try {
        const api = await apiServer({ client: "ip+agent" });
        await api.storefront.POST("/api/v1/storefront/sales-invoices/{token}/view", {
            params: { path: { token } },
            body: { version },
        });
    } catch {
        /** A lost view is a missing line in the shop's history, nothing the customer should hear about. */
    }
}

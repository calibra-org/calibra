import { storefrontConfig } from "#config/storefront";
import { verifyRevalidateSignature } from "#services/storefront_revalidate/signature";

/**
 * Staff orders (decision D21, `docs/recommendations-reference.md`). Shops have owners only; the owner
 * opens the editor through `/__editor/start` on the shop's own host, which marks that browser as a
 * staff device with a signed, httpOnly first-party cookie. The storefront then drops every Audience
 * beacon from it, and when that browser places an order the storefront server adds this header to
 * `POST /checkout/submit`: `t=<unix seconds>,v1=<hex HMAC-SHA256(secret, t + "." + subject)>`, with
 * the secret it shares with the API (`STOREFRONT_REVALIDATE_SECRET`, as for the beacons). The order
 * is stamped `placed_by_staff` and never counts in sales, best sellers, Audience or experiments.
 *
 * Only the storefront server can mint the header; a browser calling the API directly cannot. A
 * missing secret means no order is ever marked (fail-safe: real sales are never dropped).
 */
export const STAFF_ORDER_HEADER = "x-raayti-staff";

/** The fixed payload the header signs (the server-to-server call has no body of its own to sign). */
export const STAFF_ORDER_SUBJECT = "raayti-staff-order";

/** Whether a submit carries a valid staff-device signature. */
export function isStaffOrderSignature(header: string | null | undefined, nowSeconds: number): boolean {
    const secret = storefrontConfig.beacon.secret;
    if (!secret || !header) return false;
    return verifyRevalidateSignature(STAFF_ORDER_SUBJECT, header, secret, nowSeconds);
}

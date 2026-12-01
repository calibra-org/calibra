import type { HttpContext } from "@adonisjs/core/http";
import type { NextFn } from "@adonisjs/core/types/http";

import { storefrontConfig } from "#config/storefront";
import { verifyRevalidateSignature } from "#services/storefront_revalidate/signature";

/** The header the storefront signs a forwarded beacon with: `t=<unix seconds>,v1=<hex HMAC-SHA256>`. */
export const BEACON_SIGNATURE_HEADER = "x-calibra-beacon";

/**
 * Guards the Audience ingestion endpoints (`POST /storefront/visits`, `POST /storefront/vitals`):
 * only the storefront server may call them. It signs `t + "." + rawBody` with the secret it shares with
 * the API (`STOREFRONT_REVALIDATE_SECRET`, the webhook's), and the signature must be within ±300 s.
 * A browser or script calling `api.<domain>` directly cannot sign, so it can neither invent visitors
 * nor fake Speed numbers (security review finding 5; Caddy refuses the paths on the public host too).
 * No secret configured = the endpoints refuse everything.
 */
export default class StorefrontBeaconMiddleware {
    async handle(ctx: HttpContext, next: NextFn) {
        const secret = storefrontConfig.beacon.secret;
        const header = ctx.request.header(BEACON_SIGNATURE_HEADER);
        const nowSeconds = Math.floor(Date.now() / 1000);
        if (!secret || !verifyRevalidateSignature(ctx.request.raw() ?? "", header, secret, nowSeconds)) {
            return ctx.response.status(401).json({ errors: [{ message: "unsigned beacon", code: "E_UNSIGNED" }] });
        }
        return next();
    }
}

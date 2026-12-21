import encryption from "@adonisjs/core/services/encryption";
import { createHash, randomBytes } from "node:crypto";

import { salesInvoiceError } from "#exceptions/sales_invoice_error";
import SalesInvoice from "#models/sales_invoice";
import { shopIdentity, storefrontUrlFor } from "#services/messaging/shop_urls";
import { currentTenantId } from "#services/tenant_context";

/**
 * The document's payable link (`docs/invoices.md` §2.5): `<storefront origin>/i/<token>`. The token is
 * 16 random bytes in base64url (22 characters, short for the SMS). It is never stored: `token_hash`
 * (sha256) finds the document, `token_ciphertext` (the app `encryption` service, keyed by `APP_KEY`)
 * lets the dashboard show and copy the link again. A ciphertext that no longer decrypts (a rotated
 * `APP_KEY`) leaves the customer's link working through the hash; the dashboard then offers a new link.
 */

/** A link token as the public route accepts it; anything else is 404 before SQL. */
export const SALES_INVOICE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/;

/** The token length, for previews that stand in a placeholder of the same size. */
export const SALES_INVOICE_TOKEN_LENGTH = 22;

/** A freshly minted token and what is stored of it. */
export interface MintedLinkToken {
    token: string;
    hash: Buffer;
    ciphertext: string;
}

/** sha256 of a token, the lookup key (`token_hash`). */
export function hashLinkToken(token: string): Buffer {
    return createHash("sha256").update(token, "utf8").digest();
}

/**
 * The document a link opens. An unknown token, a rotated one and a malformed one (refused before SQL)
 * are the same 404; a draft has no token at all.
 */
export async function salesInvoiceByToken(token: string, opts: { forUpdate?: boolean } = {}): Promise<SalesInvoice> {
    if (!SALES_INVOICE_TOKEN_PATTERN.test(token)) throw salesInvoiceError("E_SALES_INVOICE_NOT_FOUND");
    const query = SalesInvoice.query()
        .where("tenant_id", String(currentTenantId()))
        .whereNot("status", "draft")
        .whereRaw("token_hash = ?", [hashLinkToken(token)]);
    if (opts.forUpdate) query.forUpdate();
    const invoice = await query.first();
    if (!invoice) throw salesInvoiceError("E_SALES_INVOICE_NOT_FOUND");
    return invoice;
}

/** A new random token with its hash and ciphertext. */
export function mintLinkToken(): MintedLinkToken {
    const token = randomBytes(16).toString("base64url");
    return { token, hash: hashLinkToken(token), ciphertext: encryption.encrypt(token) };
}

/** The token behind a stored ciphertext, or `null` when it no longer decrypts. */
export function revealLinkToken(ciphertext: string | null): string | null {
    if (!ciphertext) return null;
    try {
        const token = encryption.decrypt<string>(ciphertext);
        return typeof token === "string" && SALES_INVOICE_TOKEN_PATTERN.test(token) ? token : null;
    } catch {
        return null;
    }
}

/** The active shop's storefront origin (primary custom domain, else `<slug>.raayti.com`, else the spin template). */
export async function salesInvoiceOrigin(): Promise<string> {
    return storefrontUrlFor(await shopIdentity(currentTenantId()));
}

/** The public URL of a token on `origin`. */
export function salesInvoiceLinkUrl(origin: string, token: string): string {
    return `${origin}/i/${token}`;
}

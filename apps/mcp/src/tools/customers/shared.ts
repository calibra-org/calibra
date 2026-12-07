import { z } from "zod";

import { toolError } from "../../api/errors";
import { clip, normalizeMobile } from "../../conventions/text";
import { num, readPage, text } from "../common";
import type { ToolContext } from "../types";

/**
 * Pieces the customer tools share (`docs/mcp.md` §5.5): the customer handle (`id`, `{ phone }` or
 * `{ email }`) and its resolution through the customer list, which counts each row it answers
 * against the daily customer-row budget (route policy `count`), and the row readers.
 */

export const CUSTOMERS_PATH = "/api/v1/admin/customers";

export const customerRefInput = z
    .union([
        z.number().int().positive().describe("Customer id."),
        z.object({ phone: z.string().trim().min(4).max(32) }).strict(),
        z.object({ email: z.string().trim().email().max(254) }).strict(),
    ])
    .describe("The customer: id, { phone } (any digits or prefix) or { email }.");
export type CustomerRef = z.infer<typeof customerRefInput>;

type Row = Record<string, unknown>;

/** First and last name of a customer row. */
export function customerName(row: Row): string {
    return clip([text(row.first_name), text(row.last_name)].filter(Boolean).join(" ") || "—", 120);
}

/** The account email of a customer row (`user.email`), or `null` for a guest. */
export function customerEmail(row: Row): string | null {
    const user = (row.user ?? null) as Row | null;
    return text(user?.email);
}

/**
 * The national part of an Iranian mobile (`9121234567`), which matches the stored E.164 phone
 * (`+989121234567`) in the list's `q`; `null` when `value` is no mobile.
 */
export function mobileNeedle(value: string): string | null {
    const mobile = normalizeMobile(value);
    return mobile === null ? null : mobile.replace(/^0/, "");
}

/** The digits of a stored or typed phone, without the country or trunk prefix. */
function phoneTail(value: string): string {
    return value.replace(/\D/g, "").replace(/^(98|0)/, "");
}

/** The customer id of a handle; a phone or email that matches several customers is `AMBIGUOUS`. */
export async function resolveCustomerId(ctx: ToolContext, ref: CustomerRef): Promise<number> {
    if (typeof ref === "number") return ref;
    const byPhone = "phone" in ref;
    const needle = byPhone ? (mobileNeedle(ref.phone) ?? phoneTail(ref.phone)) : ref.email.toLowerCase();
    if (needle.length < 4) throw toolError("INVALID_INPUT", "That phone number is too short.", { field: "customer.phone" });
    const response = await ctx.api.request({
        route: "admin.customers.index",
        method: "GET",
        path: CUSTOMERS_PATH,
        query: { q: needle, limit: 10 },
    });
    const rows = readPage<Row>(response.data).rows;
    const matches = rows.filter((row) => {
        if (byPhone) {
            const phone = text(row.phone);
            return phone !== null && phoneTail(phone) === phoneTail(needle);
        }
        return customerEmail(row)?.toLowerCase() === needle;
    });
    const label = byPhone ? "that phone" : "that email";
    if (matches.length === 0) {
        throw toolError("NOT_FOUND", `No customer with ${label}.`, { fix: "Find them with customers_search and pass the id." });
    }
    if (matches.length > 1) {
        throw toolError("AMBIGUOUS", `${matches.length} customers have ${label}.`, {
            candidates: matches.map((row) => ({ id: num(row.id) ?? 0, label: customerName(row) })),
        });
    }
    return num(matches[0]!.id) ?? 0;
}

/** Customer status on the wire: `blocked` is stored as `suspended` (`export.ts` `STATUS_COLUMN`). */
export const CUSTOMER_STATUSES = ["active", "blocked"] as const;
export type CustomerStatus = (typeof CUSTOMER_STATUSES)[number];

/** The stored status of a wire status. */
export function storedStatus(status: CustomerStatus): string {
    return status === "blocked" ? "suspended" : "active";
}

/** The wire status of a stored one. */
export function wireStatus(stored: unknown): string {
    return stored === "suspended" ? "blocked" : (text(stored) ?? "active");
}

import { z } from "zod";

import { toolError } from "../../api/errors";
import { adminPath, type AdminPage } from "../../conventions/links";
import { idInput } from "../catalog/shared";
import { ok, shopOf, shopOutput } from "../common";
import type { ApiRequest, ToolDefinition } from "../types";

/**
 * `reorder` (`docs/mcp.md` §5.6): set the display order of categories, attribute terms, deals,
 * collections, tax rates or a zone's shipping methods. Ordering is drag-and-drop in the dashboard;
 * these are the same endpoints the drag-and-drop UI calls, with the full new order of one level.
 */

const KINDS = ["categories", "attribute_terms", "deals", "collections", "tax_rates", "zone_methods"] as const;
type Kind = (typeof KINDS)[number];

const input = z
    .object({
        kind: z.enum(KINDS),
        parent_id: idInput
            .optional()
            .describe(
                "categories: the parent category (omit for the top level); attribute_terms: the attribute; tax_rates: the tax class; zone_methods: the shipping zone.",
            ),
        ids: z.array(idInput).min(1).max(500).describe("Every id of that level, in the new order."),
    })
    .strict();

const output = z.object({ kind: z.string(), ids: z.array(z.number()), admin_url: z.string(), shop: shopOutput });

const ADMIN_PAGE: Readonly<Record<Kind, AdminPage>> = {
    categories: "categories",
    attribute_terms: "attributes",
    deals: "deals",
    collections: "collections",
    tax_rates: "taxRates",
    zone_methods: "shipping",
};

/** Kinds whose order lives under a parent the API needs. */
const NEEDS_PARENT: ReadonlySet<Kind> = new Set(["attribute_terms", "tax_rates", "zone_methods"]);

function requestOf(kind: Kind, parentId: number | undefined, ids: number[]): ApiRequest {
    const base = "/api/v1/admin";
    switch (kind) {
        case "categories":
            return {
                route: "admin.categories.reorder",
                method: "POST",
                path: `${base}/categories/reorder`,
                body: { parent_id: parentId ?? null, ids },
            };
        case "attribute_terms":
            return {
                route: "admin.terms.reorder",
                method: "POST",
                path: `${base}/attributes/${parentId}/terms/reorder`,
                body: { ids },
            };
        case "deals":
            return { route: "admin.deals.reorder", method: "POST", path: `${base}/deals/reorder`, body: { ids } };
        case "collections":
            return { route: "admin.collections.reorder", method: "POST", path: `${base}/collections/reorder`, body: { ids } };
        case "tax_rates":
            return {
                route: "admin.taxRates.reorder",
                method: "POST",
                path: `${base}/tax-rates/reorder`,
                body: { tax_class_id: parentId, ids },
            };
        case "zone_methods":
            return {
                route: "admin.shippingZoneMethods.reorder",
                method: "POST",
                path: `${base}/shipping-zones/${parentId}/methods/reorder`,
                body: { ids },
            };
    }
}

export const reorder: ToolDefinition<typeof input, typeof output> = {
    name: "reorder",
    title: "Change a display order",
    description:
        "Change the display order / ترتیب نمایش of categories, attribute terms, deals, collections, tax rates or a shipping zone's methods. Pass every id of that level in the new order.",
    toolset: "marketing",
    access: "write",
    capability: ["catalog.manage", "settings.manage"],
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    input,
    output,
    apiRoutes: [
        "admin.categories.reorder",
        "admin.terms.reorder",
        "admin.deals.reorder",
        "admin.collections.reorder",
        "admin.taxRates.reorder",
        "admin.shippingZoneMethods.reorder",
    ],
    async handler(args, ctx) {
        if (NEEDS_PARENT.has(args.kind) && args.parent_id === undefined) {
            throw toolError("INVALID_INPUT", `Reordering ${args.kind} needs parent_id.`, { field: "parent_id" });
        }
        if (new Set(args.ids).size !== args.ids.length) throw toolError("INVALID_INPUT", "ids repeat an id.", { field: "ids" });
        await ctx.api.request(requestOf(args.kind, args.parent_id, args.ids));
        const adminUrl = ctx.adminUrl(
            args.kind === "attribute_terms" ? adminPath("attribute", { id: args.parent_id! }) : adminPath(ADMIN_PAGE[args.kind]),
        );
        return ok(
            { kind: args.kind, ids: args.ids, admin_url: adminUrl, shop: shopOf(ctx.grant) },
            `New order of ${args.kind}: ${args.ids.slice(0, 30).join(", ")}${args.ids.length > 30 ? ", …" : ""}.\n${adminUrl}`,
        );
    },
};

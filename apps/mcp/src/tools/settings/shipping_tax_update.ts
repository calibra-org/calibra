import { z } from "zod";

import { toolError } from "../../api/errors";
import { adminPath } from "../../conventions/links";
import { idInput } from "../catalog/shared";
import { conventionsOf, num, ok, optional, requestIdInput, shopOf, shopOutput, text } from "../common";
import type { ApiRequest, ToolDefinition } from "../types";

import { ADMIN, dataRow, type Row, zoneMethodBody, zoneMethodOut } from "./shared";

/**
 * `shipping_tax_update` (`docs/mcp.md` §5.8): create or change a shipping zone, a shipping method, a
 * zone's method (its price and conditions) or a tax rate. `data` is the API's own body for that
 * entity, validated there (method titles go through the shopper-text check). The only money, a zone
 * method's `settings.cost` / `settings.min_amount`, comes in as `{ amount, unit }` and goes back as
 * `{ rial, toman, display }` (§6.1). Deleting is two steps through `destructive_preview`. `estimate_preview` asks the API what
 * delivery date the given delivery settings would promise today, without saving anything.
 */

const ENTITIES = ["zone", "method", "zone_method", "tax_rate"] as const;
type Entity = (typeof ENTITIES)[number];

const input = z
    .object({
        entity: z.enum(ENTITIES),
        op: z.enum(["create", "update"]).optional().describe("Required with data."),
        id: idInput.optional().describe("The entity to update (op update)."),
        zone_id: idInput.optional().describe("entity zone_method: the shipping zone."),
        data: z
            .record(z.string(), z.unknown())
            .optional()
            .describe(
                'The fields as the dashboard sends them (settings_get shipping / tax_rates shows the shape). A zone method\'s price goes in settings.cost (free shipping: settings.min_amount) as { "amount": 50000, "unit": "toman" }.',
            ),
        estimate_preview: z
            .record(z.string(), z.unknown())
            .optional()
            .describe(
                "Delivery settings to preview a dispatch and delivery date for: delivery_mode, handling_days, dispatch_cutoff, transit_min_days, transit_max_days.",
            ),
        request_id: requestIdInput,
    })
    .strict();

const output = z.object({
    entity: z.string(),
    item: z.record(z.string(), z.unknown()).optional(),
    created: z.boolean().optional(),
    estimate: z.record(z.string(), z.unknown()).nullable().optional(),
    admin_url: z.string(),
    shop: shopOutput,
});
type Output = z.infer<typeof output>;

const COLLECTION: Readonly<Record<Entity, { route: string; path: (zoneId?: number) => string }>> = {
    zone: { route: "admin.shippingZones", path: () => `${ADMIN}/shipping-zones` },
    method: { route: "admin.shippingMethods", path: () => `${ADMIN}/shipping-methods` },
    zone_method: { route: "admin.shippingZoneMethods", path: (zoneId) => `${ADMIN}/shipping-zones/${zoneId}/methods` },
    tax_rate: { route: "admin.taxRates", path: () => `${ADMIN}/tax-rates` },
};

/** The write request of `entity` and `op`. */
export function writeRequest(args: z.infer<typeof input>): ApiRequest {
    const spec = COLLECTION[args.entity];
    if (args.entity === "zone_method" && args.zone_id === undefined) {
        throw toolError("INVALID_INPUT", "A zone method needs zone_id.", { field: "zone_id" });
    }
    if (args.op === undefined) throw toolError("INVALID_INPUT", "Saving needs op create or update.", { field: "op" });
    if (args.op === "update" && args.id === undefined) throw toolError("INVALID_INPUT", "Updating needs id.", { field: "id" });
    if (args.data === undefined || Object.keys(args.data).length === 0) {
        throw toolError("INVALID_INPUT", "Pass the fields to save in data.", { field: "data" });
    }
    const base = spec.path(args.zone_id);
    const body = args.entity === "zone_method" ? zoneMethodBody(args.data) : args.data;
    return args.op === "create"
        ? { route: `${spec.route}.store`, method: "POST", path: base, body }
        : { route: `${spec.route}.update`, method: "PATCH", path: `${base}/${args.id}`, body };
}

function label(item: Row): string {
    return text(item.name) ?? text(item.title) ?? text(item.title_default) ?? text(item.title_override) ?? text(item.label) ?? "";
}

export const shippingTaxUpdate: ToolDefinition<typeof input, typeof output> = {
    name: "shipping_tax_update",
    title: "Create or change shipping and tax",
    description:
        "Create or change a shipping zone / منطقه ارسال, a shipping method / روش ارسال, a zone's method price and conditions, or a tax rate / نرخ مالیات; or preview a delivery estimate. Deleting goes through destructive_preview.",
    toolset: "settings",
    access: "write",
    capability: "settings.manage",
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    input,
    output,
    apiRoutes: [
        "admin.shippingZones.store",
        "admin.shippingZones.update",
        "admin.shippingMethods.store",
        "admin.shippingMethods.update",
        "admin.shippingZoneMethods.store",
        "admin.shippingZoneMethods.update",
        "admin.taxRates.store",
        "admin.taxRates.update",
        "admin.shippingMethods.estimatePreview",
    ],
    async handler(args, ctx) {
        const adminUrl = ctx.adminUrl(adminPath(args.entity === "tax_rate" ? "taxRates" : "shipping"));
        const out: Output = { entity: args.entity, admin_url: adminUrl, shop: shopOf(ctx.grant) };
        const lines: string[] = [];
        const writes = args.data !== undefined || args.estimate_preview === undefined;
        if (writes) {
            const request = writeRequest(args);
            const response = await ctx.api.request(request);
            const row = dataRow(response.data);
            const item = args.entity === "zone_method" ? zoneMethodOut(row, (await conventionsOf(ctx)).money) : row;
            out.item = item;
            out.created = args.op === "create";
            const name = label(item);
            lines.push(
                `${args.op === "create" ? "Created" : "Updated"} ${args.entity.replace("_", " ")} ${num(item.id) ?? args.id ?? ""}${name === "" ? "" : ` «${name}»`}.`,
            );
        }
        if (args.estimate_preview !== undefined) {
            const answer = await optional(() =>
                ctx.api.request({
                    route: "admin.shippingMethods.estimatePreview",
                    method: "POST",
                    path: `${ADMIN}/shipping-methods/estimate-preview`,
                    body: args.estimate_preview,
                    operationIndex: 1,
                }),
            );
            out.estimate = answer === null ? null : dataRow(answer.data);
            const range = out.estimate?.estimated_delivery as Row | null | undefined;
            lines.push(
                out.estimate === null
                    ? "The delivery estimate could not be computed; check the delivery settings."
                    : `Estimate today: dispatch ${text(out.estimate?.dispatch_date) ?? "?"}, delivery ${range ? `${text(range.from)} to ${text(range.to)}` : "not available"}.`,
            );
        }
        lines.push(adminUrl);
        return ok(out, lines.join("\n"));
    },
};

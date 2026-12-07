import { z } from "zod";

import { fitItems } from "../../conventions/budget";
import { adminPath } from "../../conventions/links";
import { conventionsOf, num, ok, optional, READ_ANNOTATIONS, text } from "../common";
import type { ToolContext, ToolDefinition } from "../types";

import { ADMIN, dataRow, dataRows, requireCapability, type Row, settingsShow, valuesOf, zoneMethodOut } from "./shared";

/**
 * `settings_get` (`docs/mcp.md` §5.8): one settings area. The registry groups and the general and
 * date areas answer their values; `shipping` answers the zones with their methods, the shop's
 * methods and the dispatch calendar (a zone method's price as `{ rial, toman, display }`); `tax_rates` answers the rates and tax classes. Groups whose read
 * needs `settings.manage` answer `ROLE_REQUIRED` below admin.
 */

const AREAS = [
    "general",
    "datetime",
    "products",
    "tax",
    "notifications",
    "returns",
    "checkout",
    "merchandising",
    "recommendations",
    "shipping",
    "tax_rates",
] as const;

/** At most this many zones get their methods read (one call each). */
const MAX_ZONES = 20;

const input = z.object({ area: z.enum(AREAS) }).strict();

const record = z.record(z.string(), z.unknown());

const output = z.object({
    area: z.string(),
    values: record.optional(),
    zones: z.array(record).optional(),
    methods: z.array(record).optional(),
    calendar: record.nullable().optional(),
    rates: z.array(record).optional(),
    classes: z.array(record).optional(),
    truncated: z.boolean().optional(),
    admin_url: z.string(),
});
type Output = z.infer<typeof output>;

async function list(ctx: ToolContext, route: string, path: string): Promise<Row[]> {
    const response = await ctx.api.request({ route, method: "GET", path, query: { limit: 500 } });
    return dataRows(response.data);
}

async function shipping(ctx: ToolContext): Promise<Output> {
    const zones = await list(ctx, "admin.shippingZones.index", `${ADMIN}/shipping-zones`);
    const { money } = await conventionsOf(ctx);
    const withMethods: Row[] = [];
    for (const [index, zone] of zones.entries()) {
        const id = num(zone.id);
        if (index >= MAX_ZONES || id === null) {
            withMethods.push(zone);
            continue;
        }
        const response = await ctx.api.request({
            route: "admin.shippingZoneMethods.index",
            method: "GET",
            path: `${ADMIN}/shipping-zones/${id}/methods`,
        });
        withMethods.push({ ...zone, methods: dataRows(response.data).map((row) => zoneMethodOut(row, money)) });
    }
    const methods = await list(ctx, "admin.shippingMethods.index", `${ADMIN}/shipping-methods`);
    const calendar = await optional(() =>
        ctx.api.request({ route: "admin.shippingCalendar.show", method: "GET", path: `${ADMIN}/shipping-calendar` }),
    );
    return {
        area: "shipping",
        zones: withMethods,
        methods,
        calendar: calendar === null ? null : dataRow(calendar.data),
        admin_url: ctx.adminUrl(adminPath("shipping")),
    };
}

async function taxRates(ctx: ToolContext): Promise<Output> {
    const rates = await list(ctx, "admin.taxRates.index", `${ADMIN}/tax-rates`);
    const classes = await list(ctx, "admin.taxClasses.index", `${ADMIN}/tax-classes`);
    return { area: "tax_rates", rates, classes, admin_url: ctx.adminUrl(adminPath("taxRates")) };
}

function summary(out: Output): string {
    if (out.values !== undefined) {
        const keys = Object.entries(out.values)
            .slice(0, 25)
            .map(([key, value]) => `${key}=${typeof value === "object" ? "{…}" : String(value)}`);
        return [`Settings ${out.area}:`, keys.join(", "), out.admin_url].join("\n");
    }
    if (out.zones !== undefined) {
        const zones = out.zones
            .slice(0, 10)
            .map(
                (zone) =>
                    `- zone ${num(zone.id) ?? "?"} «${text(zone.name) ?? ""}»: ${Array.isArray(zone.methods) ? zone.methods.length : "?"} method(s)`,
            );
        return [`${out.zones.length} shipping zone(s), ${out.methods?.length ?? 0} method(s).`, ...zones, out.admin_url].join(
            "\n",
        );
    }
    return [`${out.rates?.length ?? 0} tax rate(s) in ${out.classes?.length ?? 0} class(es).`, out.admin_url].join("\n");
}

export const settingsGet: ToolDefinition<typeof input, typeof output> = {
    name: "settings_get",
    title: "Read shop settings",
    description:
        "Read one settings area / تنظیمات: general, datetime, products, tax, notifications, returns, checkout, merchandising, recommendations, shipping (zones, methods, dispatch calendar) or tax_rates.",
    toolset: "settings",
    access: "read",
    capability: "settings.view",
    tier: 0,
    annotations: READ_ANNOTATIONS,
    input,
    output,
    apiRoutes: [
        "admin.settings.general.show",
        "admin.settings.datetime.show",
        "admin.settings.groups.products.show",
        "admin.settings.groups.merchandising.show",
        "admin.settings.groups.show",
        "admin.shippingZones.index",
        "admin.shippingZoneMethods.index",
        "admin.shippingMethods.index",
        "admin.shippingCalendar.show",
        "admin.taxRates.index",
        "admin.taxClasses.index",
    ],
    async handler(args, ctx) {
        let out: Output;
        if (args.area === "shipping") out = await shipping(ctx);
        else if (args.area === "tax_rates") out = await taxRates(ctx);
        else {
            const endpoint = settingsShow(args.area);
            requireCapability(ctx, endpoint.capability, `Reading the ${args.area} settings`);
            const response = await ctx.api.request({ route: endpoint.route, method: "GET", path: endpoint.path });
            out = {
                area: args.area,
                values: valuesOf(args.area, dataRow(response.data)),
                admin_url: ctx.adminUrl(adminPath("settingsGroup", { group: args.area })),
            };
        }
        for (const key of ["zones", "methods", "rates"] as const) {
            const rows = out[key];
            if (rows === undefined) continue;
            const fitted = fitItems(rows, (kept) => ({ ...out, [key]: kept }));
            if (fitted.truncated) {
                out = { ...out, [key]: fitted.kept, truncated: true };
            }
        }
        return ok(out, summary(out));
    },
};

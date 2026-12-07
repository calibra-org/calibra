import { z } from "zod";

import { toolError } from "../../api/errors";
import { adminPath } from "../../conventions/links";
import { canonicalJson } from "../../conventions/pagination";
import { ok, shopOf, shopOutput } from "../common";
import type { ToolDefinition } from "../types";

import { dataRow, type Row, SETTINGS_PATH, settingsShow, valuesOf, WRITABLE_AREAS } from "./shared";

/**
 * `settings_update` (`docs/mcp.md` §5.8): change keys of one settings area. The API's registry
 * validates every key; a same-value change is a no-op; currency, number format, `taxes_enabled`,
 * selling locations and the whole `tax` group are refused for AI apps. The answer lists each key
 * that changed, from and to, read back from the API.
 */

const input = z
    .object({
        area: z.enum(WRITABLE_AREAS),
        values: z
            .record(z.string(), z.unknown())
            .refine((values) => Object.keys(values).length > 0, "Pass at least one key.")
            .describe(
                "The keys to change, as settings_get returned them (for general: the nested groups, e.g. { store_address: { city } }).",
            ),
    })
    .strict();

const output = z.object({
    area: z.string(),
    changed: z.record(z.string(), z.object({ from: z.unknown(), to: z.unknown() })),
    admin_url: z.string(),
    shop: shopOutput,
});

/** Keys of `after` that differ from `before`, one level deep (general nests its groups). */
export function diffValues(before: Row, after: Row, keys: readonly string[]): Record<string, { from: unknown; to: unknown }> {
    const changed: Record<string, { from: unknown; to: unknown }> = {};
    for (const key of keys) {
        const from = before[key];
        const to = after[key];
        const nested =
            typeof from === "object" &&
            from !== null &&
            !Array.isArray(from) &&
            typeof to === "object" &&
            to !== null &&
            !Array.isArray(to);
        if (nested) {
            for (const [inner, entry] of Object.entries(diffValues(from as Row, to as Row, Object.keys(to as Row)))) {
                changed[`${key}.${inner}`] = entry;
            }
        } else if (canonicalJson(from ?? null) !== canonicalJson(to ?? null)) {
            changed[key] = { from: from ?? null, to: to ?? null };
        }
    }
    return changed;
}

export const settingsUpdate: ToolDefinition<typeof input, typeof output> = {
    name: "settings_update",
    title: "Change shop settings",
    description:
        "Change keys of one settings area / تغییر تنظیمات: general, datetime, products, notifications, returns, checkout, merchandising or recommendations. Currency, number format, taxes and selling locations stay in the dashboard. Returns each changed key from and to.",
    toolset: "settings",
    access: "write",
    capability: "settings.manage",
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    input,
    output,
    apiRoutes: [
        "admin.settings.general.show",
        "admin.settings.datetime.show",
        "admin.settings.groups.products.show",
        "admin.settings.groups.merchandising.show",
        "admin.settings.groups.show",
        "admin.settings.general.update",
        "admin.settings.datetime.update",
        "admin.settings.groups.update",
    ],
    async handler(args, ctx) {
        const show = settingsShow(args.area);
        const bespoke = args.area === "general" || args.area === "datetime";
        const before = valuesOf(
            args.area,
            dataRow((await ctx.api.request({ route: show.route, method: "GET", path: show.path })).data),
        );
        const unknown = bespoke ? [] : Object.keys(args.values).filter((key) => !(key in before));
        if (unknown.length > 0) {
            throw toolError("INVALID_INPUT", `Unknown ${args.area} setting(s): ${unknown.join(", ")}.`, {
                field: `values.${unknown[0]}`,
                fix: `Use the keys settings_get returns for ${args.area}.`,
            });
        }
        const response = await ctx.api.request({
            route: bespoke ? `admin.settings.${args.area}.update` : "admin.settings.groups.update",
            method: "PATCH",
            path: `${SETTINGS_PATH}/${args.area}`,
            body: bespoke ? args.values : { values: args.values },
        });
        const after = valuesOf(args.area, dataRow(response.data));
        const changed = diffValues(before, after, Object.keys(args.values));
        const adminUrl = ctx.adminUrl(adminPath("settingsGroup", { group: args.area }));
        const lines = Object.entries(changed)
            .slice(0, 20)
            .map(([key, entry]) => `- ${key}: ${canonicalJson(entry.from)} → ${canonicalJson(entry.to)}`);
        return ok(
            { area: args.area, changed, admin_url: adminUrl, shop: shopOf(ctx.grant) },
            lines.length === 0
                ? `No ${args.area} setting changed (the values were already set).\n${adminUrl}`
                : [`Changed ${lines.length} ${args.area} setting(s):`, ...lines, adminUrl].join("\n"),
        );
    },
};

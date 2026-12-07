import { z } from "zod";

import { toolError } from "../../api/errors";
import { ok, readPage, requestIdInput, shopOf, shopOutput, text } from "../common";
import type { ToolContext, ToolDefinition } from "../types";

import { dataOf, idInput, PRODUCT_LOCALE, translationOf } from "./shared";
import {
    attributeIdInput,
    collectionPath,
    KIND_SPECS,
    type TaxonomyKind,
    taxonomyAdminUrl,
    taxonomyItem,
    taxonomyItemOutput,
    taxonomyKindInput,
} from "./taxonomy";

/**
 * `taxonomy_upsert` (`docs/mcp.md` §5.3): create a category, tag, brand, attribute, attribute term or
 * shipping class, or rename / move one (`id` given). Text goes into the Persian translation, which
 * the API writes whole, so an update resends the stored row with the given fields replaced. The API
 * refuses contact details and outside links in names and descriptions (DLP).
 */

const SLUG = /^[a-z0-9][a-z0-9-]*$/;

const input = z
    .object({
        kind: taxonomyKindInput,
        id: idInput.optional().describe("Update this item; omit to create."),
        name: z.string().trim().min(1).max(200).optional().describe("Persian name (required to create)."),
        slug: z
            .string()
            .trim()
            .min(1)
            .max(100)
            .optional()
            .describe("URL slug; required to create an attribute (its code, a-z 0-9 -) or a shipping class."),
        parent_id: idInput.nullable().optional().describe("Category only: the parent category, or null for top level."),
        description: z.string().trim().max(2_000).nullable().optional(),
        attribute_id: attributeIdInput,
        request_id: requestIdInput,
    })
    .strict();

const output = z.object({
    item: taxonomyItemOutput,
    created: z.boolean(),
    admin_url: z.string(),
    shop: shopOutput,
});

type Args = z.infer<typeof input>;
type Row = Record<string, unknown>;

function refuse(field: string, message: string): never {
    throw toolError("INVALID_INPUT", message, { field });
}

/** Field checks the API would answer less clearly. */
function check(args: Args): void {
    const creating = args.id === undefined;
    if (creating && args.name === undefined) refuse("name", "A name is needed to create.");
    if (args.parent_id !== undefined && args.kind !== "category") refuse("parent_id", "Only categories have a parent.");
    if (args.description !== undefined && !KIND_SPECS[args.kind].fields.includes("description")) {
        refuse("description", `A ${args.kind} has no description.`);
    }
    if (args.kind === "attribute") {
        if (creating && args.slug === undefined) refuse("slug", "An attribute needs a code (slug), e.g. color.");
        if (!creating && args.slug !== undefined) refuse("slug", "An attribute's code cannot change.");
        if (args.slug !== undefined && (!SLUG.test(args.slug) || args.slug.startsWith("pa_"))) {
            refuse("slug", "An attribute code uses a-z, 0-9 and -, and does not start with pa_.");
        }
    }
    if (args.kind === "shipping_class" && creating && args.slug === undefined) refuse("slug", "A shipping class needs a slug.");
    if (
        !creating &&
        args.name === undefined &&
        args.slug === undefined &&
        args.description === undefined &&
        args.parent_id === undefined
    ) {
        refuse("name", "No change given.");
    }
}

/** The stored row of `id` (for the translation columns an update keeps). */
async function storedRow(ctx: ToolContext, kind: TaxonomyKind, path: string, id: number): Promise<Row> {
    const response = await ctx.api.request({
        route: `admin.${KIND_SPECS[kind].stem}.index`,
        method: "GET",
        path,
        query: { "filter[]": [`id:eq:${id}`], limit: 1 },
    });
    const row = readPage<Row>(response.data).rows[0];
    if (row === undefined)
        throw toolError("NOT_FOUND", `No ${kind} ${id}.`, { fix: "Find it with taxonomy_list and pass its id." });
    return row;
}

/** The Persian translation row to send, or `null` when no text changes. */
function translation(args: Args, stored: Row | null): Row | null {
    const spec = KIND_SPECS[args.kind];
    const translationSlug = spec.fields.includes("slug") ? args.slug : undefined;
    if (args.name === undefined && translationSlug === undefined && args.description === undefined) return null;
    const previous = stored === null ? {} : (translationOf(stored) ?? {});
    const row: Row = { locale: PRODUCT_LOCALE };
    for (const field of spec.fields) {
        const value = previous[field] ?? (field === "name" ? stored?.name : undefined);
        if (value !== undefined && value !== null) row[field] = value;
    }
    if (args.name !== undefined) row.name = args.name;
    if (translationSlug !== undefined) row.slug = translationSlug;
    if (args.description !== undefined) row.description = args.description;
    if (text(row.name) === null) refuse("name", "The item has no Persian name to keep; pass name.");
    return row;
}

function body(args: Args, stored: Row | null): Row {
    const out: Row = {};
    const row = translation(args, stored);
    if (row !== null) out.translations = [row];
    if (args.kind === "category" && args.parent_id !== undefined) out.parent_id = args.parent_id;
    if (args.kind === "attribute" && stored === null) out.code = args.slug;
    if (args.kind === "shipping_class" && args.slug !== undefined) out.slug = args.slug;
    return out;
}

export const taxonomyUpsert: ToolDefinition<typeof input, typeof output> = {
    name: "taxonomy_upsert",
    title: "Create or update a category, tag, brand or attribute",
    description:
        "Create or update a category / دسته‌بندی, tag / برچسب, brand / برند, attribute / ویژگی, attribute term / مقدار ویژگی or shipping class: Persian name, slug, parent category, description. Pass id to update; pass request_id when creating.",
    toolset: "catalog",
    access: "write",
    capability: "catalog.manage",
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    input,
    output,
    apiRoutes: [
        "admin.categories.index",
        "admin.tags.index",
        "admin.brands.index",
        "admin.attributes.index",
        "admin.terms.index",
        "admin.shippingClasses.index",
        "admin.categories.store",
        "admin.categories.patch",
        "admin.tags.store",
        "admin.tags.patch",
        "admin.brands.store",
        "admin.brands.patch",
        "admin.attributes.store",
        "admin.attributes.patch",
        "admin.terms.store",
        "admin.terms.patch",
        "admin.shippingClasses.store",
        "admin.shippingClasses.patch",
    ],
    async handler(args, ctx) {
        check(args);
        const spec = KIND_SPECS[args.kind];
        const path = collectionPath(args.kind, args.attribute_id);
        const creating = args.id === undefined;
        const stored = creating ? null : await storedRow(ctx, args.kind, path, args.id!);
        const response = await ctx.api.request({
            route: `admin.${spec.stem}.${creating ? "store" : "patch"}`,
            method: creating ? "POST" : "PATCH",
            path: creating ? path : `${path}/${args.id}`,
            body: body(args, stored),
        });
        const item = taxonomyItem(args.kind, dataOf(response.data));
        if (args.kind === "attribute_term" && item.attribute_id === undefined) item.attribute_id = args.attribute_id;
        const out = {
            item,
            created: creating,
            admin_url: taxonomyAdminUrl(ctx, args.kind, item),
            shop: shopOf(ctx.grant),
        };
        return ok(
            out,
            `${creating ? "Created" : "Updated"} ${args.kind} ${item.id} «${item.name}»${item.slug ? ` (${item.slug})` : ""}.\n${out.admin_url}`,
        );
    },
};

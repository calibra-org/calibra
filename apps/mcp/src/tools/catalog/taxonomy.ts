import { z } from "zod";

import { toolError } from "../../api/errors";
import { adminPath } from "../../conventions/links";
import { num, text } from "../common";
import type { ToolContext } from "../types";

import { idInput, translationOf } from "./shared";

/**
 * The six catalog taxonomies the `taxonomy_*` tools reach (`docs/mcp.md` §5.3): their routes, paths
 * and how a row reads. Terms live under their attribute (`/attributes/:attribute_id/terms`).
 */

export const TAXONOMY_KINDS = ["category", "tag", "brand", "attribute", "attribute_term", "shipping_class"] as const;
export type TaxonomyKind = (typeof TAXONOMY_KINDS)[number];

interface KindSpec {
    /** Route-name stem (`admin.<stem>.index` / `.store` / `.patch`). */
    stem: string;
    /** Collection path under `/api/v1/admin`, `:attribute_id` filled for terms. */
    path: string;
    /** Whether the list takes `q`. */
    search: boolean;
    /** Translation columns a write sends. */
    fields: readonly ("name" | "slug" | "description")[];
}

export const KIND_SPECS: Readonly<Record<TaxonomyKind, KindSpec>> = {
    category: { stem: "categories", path: "/categories", search: true, fields: ["name", "slug", "description"] },
    tag: { stem: "tags", path: "/tags", search: true, fields: ["name", "slug", "description"] },
    brand: { stem: "brands", path: "/brands", search: true, fields: ["name", "slug", "description"] },
    attribute: { stem: "attributes", path: "/attributes", search: true, fields: ["name"] },
    attribute_term: {
        stem: "terms",
        path: "/attributes/:attribute_id/terms",
        search: true,
        fields: ["name", "slug", "description"],
    },
    shipping_class: { stem: "shippingClasses", path: "/shipping-classes", search: false, fields: ["name", "description"] },
};

export const taxonomyKindInput = z
    .enum(TAXONOMY_KINDS)
    .describe(
        "category (دسته‌بندی), tag (برچسب), brand (برند), attribute (ویژگی), attribute_term (مقدار ویژگی), shipping_class (کلاس حمل).",
    );

export const attributeIdInput = idInput.optional().describe("The attribute, for kind attribute_term.");

/** The collection path of `kind` (terms need their attribute). */
export function collectionPath(kind: TaxonomyKind, attributeId: number | undefined): string {
    const spec = KIND_SPECS[kind];
    if (kind === "attribute_term" && attributeId === undefined) {
        throw toolError("INVALID_INPUT", "attribute_term needs attribute_id.", { field: "attribute_id" });
    }
    return `/api/v1/admin${spec.path.replace(":attribute_id", String(attributeId))}`;
}

export const taxonomyItemOutput = z.object({
    id: z.number(),
    name: z.string(),
    slug: z.string().nullable(),
    parent_id: z.number().nullable().optional(),
    attribute_id: z.number().optional(),
    count: z.number().nullable().optional(),
    position: z.number().nullable().optional(),
});
export type TaxonomyItem = z.infer<typeof taxonomyItemOutput>;

/** One taxonomy row as the tools show it. */
export function taxonomyItem(kind: TaxonomyKind, row: Record<string, unknown>): TaxonomyItem {
    const translation = translationOf(row);
    const id = num(row.id) ?? 0;
    const item: TaxonomyItem = {
        id,
        name: text(row.name) ?? text(translation?.name) ?? `#${id}`,
        slug: kind === "attribute" ? text(row.code) : (text(row.slug) ?? text(translation?.slug)),
    };
    if (kind === "category") item.parent_id = num(row.parent_id);
    if (kind === "attribute_term") item.attribute_id = num(row.attribute_id) ?? undefined;
    const count = num(row.used_count ?? row.count);
    if (count !== null) item.count = count;
    const position = num(row.menu_order);
    if (position !== null) item.position = position;
    return item;
}

/** The dashboard page of a taxonomy row. */
export function taxonomyAdminUrl(ctx: ToolContext, kind: TaxonomyKind, item: { id: number; attribute_id?: number }): string {
    switch (kind) {
        case "category":
            return ctx.adminUrl(adminPath("categories"));
        case "tag":
            return ctx.adminUrl(adminPath("tags"));
        case "brand":
            return ctx.adminUrl(adminPath("brands"));
        case "attribute":
            return ctx.adminUrl(adminPath("attribute", { id: item.id }));
        case "attribute_term":
            return item.attribute_id === undefined
                ? ctx.adminUrl(adminPath("attributes"))
                : ctx.adminUrl(adminPath("attribute", { id: item.attribute_id }));
        case "shipping_class":
            return ctx.adminUrl(adminPath("shipping"));
    }
}

import { z } from "zod";

import { adminPath } from "../../conventions/links";
import { conventionsOf, num, ok, shopOf, shopOutput, text } from "../common";
import { approvalFields, approvalOf, approvalText, writeOrPlan } from "../plans";
import type { ToolDefinition } from "../types";

import { dataOf, fetchProduct, nameOf, PRODUCTS_PATH, productRefInput, resolveProductId } from "./shared";

/**
 * `product_trash` (`docs/mcp.md` §5.3): move one product to the trash or bring it back. Never a
 * permanent delete (a grant's `force` is refused by the API). Trashing counts against `trash_per_day`;
 * past it, an approvable refusal becomes an `over_budget` plan.
 */

const input = z
    .object({
        product: productRefInput,
        action: z.enum(["trash", "restore"]).describe("trash = move to the trash (زباله‌دان); restore = bring back."),
    })
    .strict();

const output = z.object({
    product: z.object({ id: z.number(), name: z.string(), status: z.string() }),
    trashed: z.boolean(),
    admin_url: z.string(),
    shop: shopOutput,
    ...approvalFields,
});

export const productTrash: ToolDefinition<typeof input, typeof output> = {
    name: "product_trash",
    title: "Trash or restore a product",
    description:
        "Move a product to the trash / حذف به زباله‌دان, or restore it / بازگردانی. Never deletes permanently. Trashing over the daily limit returns an approval plan instead.",
    toolset: "catalog",
    access: "write",
    capability: "catalog.manage",
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    input,
    output,
    apiRoutes: [
        "admin.products.index",
        "admin.products.show",
        "admin.products.destroy",
        "admin.products.restore",
        "admin.mcp.plans.store",
    ],
    async handler(args, ctx) {
        const id = await resolveProductId(ctx, args.product);
        const path = `${PRODUCTS_PATH}/${id}`;
        const adminUrl = ctx.adminUrl(adminPath("product", { id }));
        const shop = shopOf(ctx.grant);

        if (args.action === "restore") {
            const response = await ctx.api.request({
                route: "admin.products.restore",
                method: "POST",
                path: `${path}/restore`,
            });
            const row = dataOf(response.data);
            const product = { id, name: nameOf(row) ?? `#${id}`, status: text(row.status) ?? "draft" };
            return ok(
                { product, trashed: false, admin_url: adminUrl, shop },
                `Restored product ${id} «${product.name}» (${product.status}).\n${adminUrl}`,
            );
        }

        const stored = await fetchProduct(ctx, id);
        const product = { id: num(stored.id) ?? id, name: nameOf(stored) ?? `#${id}`, status: text(stored.status) ?? "unknown" };
        const result = await writeOrPlan(
            ctx,
            "product_trash",
            () => ctx.api.request({ route: "admin.products.destroy", method: "DELETE", path }),
            { route: "admin.products.destroy", method: "DELETE", path, body: null },
        );
        if ("plan" in result) {
            const context = await conventionsOf(ctx);
            return ok(
                { product, trashed: false, admin_url: adminUrl, shop, ...approvalOf(result.plan, context) },
                approvalText(result.plan),
            );
        }
        return ok(
            { product, trashed: true, admin_url: adminUrl, shop },
            `Moved product ${id} «${product.name}» to the trash; product_trash with action restore brings it back.\n${adminUrl}`,
        );
    },
};

import { z } from "zod";

import { toolError } from "../../api/errors";
import { adminPath } from "../../conventions/links";
import { dataOf } from "../catalog/shared";
import { num, ok, requestIdInput, shopOf, shopOutput, text } from "../common";
import type { ToolDefinition } from "../types";

import { PAGE_PRESETS, PAGES_PATH, type Row, titleOf } from "./pages";

/**
 * `page_create` (`docs/mcp.md` §5.7): a hidden content page from a starter layout. Never published
 * here: a person publishes it in the dashboard.
 */

const createInput = z
    .object({
        title: z.string().trim().min(1).max(120).describe("The page title (Persian)."),
        slug: z.string().trim().min(1).max(200).optional().describe("The URL slug; the API normalises it. Omit to derive one."),
        preset: z
            .enum(PAGE_PRESETS)
            .optional()
            .describe("A starter layout (default blank): about, contact, faq, terms, privacy, returns, shipping, landing."),
        request_id: requestIdInput,
    })
    .strict();

const createOutput = z.object({
    page: z.object({ id: z.number(), title: z.string(), slug: z.string(), status: z.string() }),
    admin_url: z.string(),
    shop: shopOutput,
    note: z.string(),
});

const PUBLISH_NOTE =
    "The page is hidden until a person publishes it in the dashboard; design its body with draft_get / draft_update.";

export const pageCreate: ToolDefinition<typeof createInput, typeof createOutput> = {
    name: "page_create",
    title: "Create a content page",
    description:
        "Create a hidden content page / ساخت صفحه (about, terms, FAQ, landing…) from a starter layout. It is never published here: design it with draft_update and a person publishes it in the dashboard.",
    toolset: "content",
    access: "write",
    capability: "content.manage",
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    input: createInput,
    output: createOutput,
    apiRoutes: ["admin.pages.presets", "admin.pages.slugCheck", "admin.pages.store"],
    async handler(args, ctx) {
        const preset = args.preset ?? "blank";
        if (preset !== "blank") {
            const presets = await ctx.api.request<{ data?: Row[] }>({
                route: "admin.pages.presets",
                method: "GET",
                path: `${PAGES_PATH}/presets`,
            });
            const rows = Array.isArray(presets.data?.data) ? presets.data.data : [];
            const found = rows.find((row) => row.key === preset);
            if (found === undefined) {
                throw toolError("INVALID_INPUT", `This shop's template has no ${preset} preset.`, {
                    field: "preset",
                    fix: `Use one of: blank, ${rows
                        .map((row) => text(row.key))
                        .filter((key) => key !== null)
                        .join(", ")}.`,
                });
            }
            if (found.exists === true && args.slug === undefined) {
                throw toolError("INVALID_INPUT", `The ${preset} page already exists.`, {
                    field: "preset",
                    fix: "Find it with pages_list, or pass a different slug.",
                });
            }
        }
        if (args.slug !== undefined) {
            const check = await ctx.api.request<{ data?: Row }>({
                route: "admin.pages.slugCheck",
                method: "GET",
                path: `${PAGES_PATH}/slug-check`,
                query: { slug: args.slug },
            });
            const answer = check.data?.data ?? {};
            if (answer.available === false) {
                throw toolError(
                    "INVALID_INPUT",
                    `The slug ${text(answer.slug) ?? args.slug} cannot be used (${text(answer.reason) ?? "taken"}).`,
                    {
                        field: "slug",
                        fix: "Pick another slug.",
                    },
                );
            }
        }
        const response = await ctx.api.request({
            route: "admin.pages.store",
            method: "POST",
            path: PAGES_PATH,
            body: { preset, title: { fa: args.title }, ...(args.slug === undefined ? {} : { slug: args.slug }) },
        });
        const row = dataOf(response.data);
        const id = num(row.id) ?? 0;
        const page = {
            id,
            title: titleOf(row) || args.title,
            slug: text(row.slug) ?? "",
            status: text(row.display_status) ?? "hidden",
        };
        const adminUrl = ctx.adminUrl(adminPath("page", { id }));
        return ok(
            { page, admin_url: adminUrl, shop: shopOf(ctx.grant), note: PUBLISH_NOTE },
            `Created page ${id} «${page.title}» /${page.slug} (${page.status}). ${PUBLISH_NOTE}\n${adminUrl}`,
        );
    },
};

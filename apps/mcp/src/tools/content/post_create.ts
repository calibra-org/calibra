import { z } from "zod";

import { adminPath } from "../../conventions/links";
import { dataOf, idInput } from "../catalog/shared";
import { num, ok, requestIdInput, shopOf, shopOutput, text } from "../common";
import type { ToolDefinition } from "../types";

import { MAX_CATEGORIES_PER_POST, MAX_TAGS_PER_POST, POST_TITLE_MAX, postTitleOf, POSTS_PATH } from "./posts";

/**
 * `post_create` (`docs/mcp.md` §5.7, blog spec §4.2): a hidden blog post with an empty body, in
 * existing categories and tags. Never published here: its body is written with `draft_update`
 * (`{ post_id }`) and a person publishes it in the dashboard.
 */

const ids = (max: number) => z.array(idInput).max(max);

const createInput = z
    .object({
        title: z.string().trim().min(1).max(POST_TITLE_MAX).describe("The post title (Persian)."),
        slug: z.string().trim().min(1).max(200).optional().describe("The URL slug; the API normalises it. Omit to derive one."),
        category_ids: ids(MAX_CATEGORIES_PER_POST)
            .optional()
            .describe("Existing category ids from post_taxonomy_list (at most 5)."),
        tag_ids: ids(MAX_TAGS_PER_POST).optional().describe("Existing tag ids from post_taxonomy_list (at most 20)."),
        request_id: requestIdInput,
    })
    .strict();

const createOutput = z.object({
    post: z.object({ id: z.number(), title: z.string(), slug: z.string(), status: z.string() }),
    admin_url: z.string(),
    shop: shopOutput,
    note: z.string(),
});

const PUBLISH_NOTE =
    "The post is a hidden draft with an empty body until a person publishes it in the dashboard; write its body with draft_get / draft_update and target { post_id }.";

export const postCreate: ToolDefinition<typeof createInput, typeof createOutput> = {
    name: "post_create",
    title: "Create a blog post",
    description:
        "Create a hidden blog post draft / نوشته جدید (مجله، وبلاگ) with a Persian title, an optional slug and existing category and tag ids. It is never published here: write its body with draft_update and a person publishes it in the dashboard.",
    toolset: "content",
    access: "write",
    capability: "content.manage",
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    input: createInput,
    output: createOutput,
    apiRoutes: ["admin.posts.store"],
    async handler(args, ctx) {
        const response = await ctx.api.request({
            route: "admin.posts.store",
            method: "POST",
            path: POSTS_PATH,
            body: {
                title: { fa: args.title },
                ...(args.slug === undefined ? {} : { slug: args.slug }),
                ...(args.category_ids === undefined ? {} : { category_ids: args.category_ids }),
                ...(args.tag_ids === undefined ? {} : { tag_ids: args.tag_ids }),
            },
        });
        const row = dataOf(response.data);
        const id = num(row.id) ?? 0;
        const post = {
            id,
            title: postTitleOf(row.title)?.fa || args.title,
            slug: text(row.slug) ?? "",
            status: text(row.display_status) ?? "draft",
        };
        const adminUrl = ctx.adminUrl(adminPath("post", { id }));
        return ok(
            { post, admin_url: adminUrl, shop: shopOf(ctx.grant), note: PUBLISH_NOTE },
            `Created post ${id} «${post.title}» /blog/${post.slug} (${post.status}). ${PUBLISH_NOTE}\n${adminUrl}`,
        );
    },
};

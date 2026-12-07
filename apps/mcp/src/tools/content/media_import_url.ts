import { z } from "zod";

import { toolError } from "../../api/errors";
import { adminPath } from "../../conventions/links";
import { dataOf, idInput } from "../catalog/shared";
import { num, ok, requestIdInput, shopOf, shopOutput, text } from "../common";
import type { ToolDefinition } from "../types";

/**
 * `media_import_url` (`docs/mcp.md` §5.7): copy one image from an allowed web address into the
 * media library. Visible only when the owner listed import hosts (`policy.media_import`). The schema
 * mirrors the API's URL rules so the model gets a precise refusal early: `https:` on port 443, at
 * most 512 characters, no query, no fragment, no user info, no IP-literal host. The API also checks
 * the host against the owner's list, follows no redirect and decodes the image itself.
 */

const MAX_URL = 512;
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/** Why `raw` breaks a §5.7 URL rule, or `null`. */
export function importUrlProblem(raw: string): string | null {
    if (raw.length > MAX_URL) return `longer than ${MAX_URL} characters`;
    if (raw.includes("?") || raw.includes("#")) return "has a query or fragment";
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        return "is not a URL";
    }
    if (url.protocol !== "https:") return "is not https";
    if (url.port !== "" && url.port !== "443") return "uses a port other than 443";
    if (url.username !== "" || url.password !== "") return "carries user info";
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (IPV4.test(host) || host.includes(":")) return "uses an IP address instead of a host name";
    return null;
}

const input = z
    .object({
        url: z
            .string()
            .trim()
            .min(8)
            .max(MAX_URL)
            .describe("https image URL on a host the shop owner allowed; no query string or fragment."),
        alt: z.string().trim().max(512).optional().describe("Alt text (Persian)."),
        folder_id: idInput.optional(),
        request_id: requestIdInput,
    })
    .strict();

const output = z.object({
    media: z.object({ id: z.number(), url: z.string(), width: z.number().nullable(), height: z.number().nullable() }),
    admin_url: z.string(),
    shop: shopOutput,
});

export const mediaImportUrl: ToolDefinition<typeof input, typeof output> = {
    name: "media_import_url",
    title: "Import an image from a URL",
    description:
        "Import one image / بارگذاری تصویر from an https URL on a host the shop owner allowed into the media library, and return its media id for product or design fields.",
    toolset: "content",
    access: "write",
    capability: "content.manage",
    visibleWhen: (grant) => grant.policy.mediaImport,
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    input,
    output,
    apiRoutes: ["admin.media.import"],
    async handler(args, ctx) {
        const problem = importUrlProblem(args.url);
        if (problem !== null) {
            throw toolError("INVALID_INPUT", `The URL ${problem}.`, {
                field: "url",
                fix: "Use a plain https image URL (no ?query or #fragment) on a host the owner allowed.",
            });
        }
        const response = await ctx.api.request({
            route: "admin.media.import",
            method: "POST",
            path: "/api/v1/admin/media/import",
            body: { url: args.url, alt: args.alt, folder_id: args.folder_id },
        });
        const row = dataOf(response.data);
        const id = num(row.id) ?? 0;
        const media = { id, url: text(row.url) ?? "", width: num(row.width), height: num(row.height) };
        const adminUrl = ctx.adminUrl(adminPath("mediaItem", { id }));
        return ok(
            { media, admin_url: adminUrl, shop: shopOf(ctx.grant) },
            `Imported image as media ${id}${media.width === null ? "" : ` (${media.width}×${media.height})`}. Use media id ${id} in product images or design fields.\n${adminUrl}`,
        );
    },
};

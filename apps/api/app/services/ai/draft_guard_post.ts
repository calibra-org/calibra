import type { PostDocument, PostNode } from "@raayti/composer/post";

import { assertShopperTextsSafe, type ShopperText } from "#services/ai/dlp";
import { assertNoNewExternalLinks } from "#services/ai/draft_guard";
import type { McpRequestContext } from "#services/ai/grant_types";

/**
 * The grant checks on a post draft an AI app writes (`PUT /mcp/drafts/posts/:id`, blog spec §3.2,
 * `docs/mcp.md` §4.9.5): no new external link (a `url` link on text or on a button whose address the
 * stored draft does not already carry), and DLP on every text the write adds, the draft titles
 * included. Only what shoppers read is scanned (text runs, alt texts, captions, titles, labels,
 * notes, citations), never node names or attribute enums. Texts compare by value, so moving or
 * re-inserting the owner's own text is never blamed on the AI app.
 */

/** The shopper-visible strings of a post body, each with its dotted path below `prefix`. */
export function postTextLeaves(prefix: string, doc: PostDocument | null | undefined): Array<[string, string]> {
    const out: Array<[string, string]> = [];
    const push = (path: string, value: unknown) => {
        if (typeof value === "string" && value !== "") out.push([path, value]);
    };
    const visit = (node: PostNode, path: string) => {
        const attrs = (node as { attrs?: Record<string, unknown> }).attrs ?? {};
        switch (node.type) {
            case "text":
                push(`${path}.text`, node.text);
                break;
            case "image":
            case "embed":
            case "callout":
            case "tocMarker":
            case "productGrid":
            case "productCard":
            case "button":
            case "blockquote":
                for (const key of ["alt", "caption", "title", "note", "label", "cite"]) push(`${path}.attrs.${key}`, attrs[key]);
                break;
            case "gallery":
                (node.attrs.items ?? []).forEach((item, index) => {
                    push(`${path}.attrs.items.${index}.alt`, item.alt);
                    push(`${path}.attrs.items.${index}.caption`, item.caption);
                });
                break;
            default:
                break;
        }
        const children = (node as { content?: PostNode[] }).content;
        if (Array.isArray(children)) children.forEach((child, index) => visit(child, `${path}.content.${index}`));
    };
    (doc?.content ?? []).forEach((block, index) => visit(block as PostNode, `${prefix}.content.${index}`));
    return out;
}

/**
 * Runs both grant checks on a post draft write: 422 `E_MCP_FIELD_FORBIDDEN` (reason
 * `external_link`) for a new external link, DLP on added body text and on changed titles. A no-op
 * without a grant.
 */
export async function assertPostDraftSafe(
    next: { document: PostDocument; title: { fa: string; en: string | null } },
    stored: { document: PostDocument; title: { fa: string; en: string | null } },
    mcp: McpRequestContext | undefined,
): Promise<void> {
    if (!mcp) return;
    assertNoNewExternalLinks("document", next.document, stored.document, mcp);
    const known = new Set(postTextLeaves("document", stored.document).map(([, value]) => value));
    const added: ShopperText[] = postTextLeaves("document", next.document)
        .filter(([, value]) => !known.has(value))
        .map(([field, value]) => ({ field, value }));
    added.push({ field: "title", value: next.title, previous: stored.title });
    await assertShopperTextsSafe(added, mcp);
}

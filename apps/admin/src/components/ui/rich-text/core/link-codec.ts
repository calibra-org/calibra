import type { LinkTarget, LinkValue } from "@raayti/links";
import type { Editor } from "@tiptap/react";

import { richTextHref } from "#/components/link-picker/href";
import { linkDisplayText, normalizeLinkHref } from "#/components/ui/rich-text-link";

/** What the link control writes: the link mark's attributes, and the text a bare cursor inserts. */
export interface LinkWrite {
    attrs: Record<string, unknown>;
    text: string;
}

/**
 * How a preset stores a link mark. The description stores a plain `href` that nothing resolves
 * later; the post stores a structured `LinkValue` (`post/link.ts`). The link control (`link-control.tsx`)
 * only talks to the codec, so both presets share it.
 */
export interface LinkCodec {
    /**
     * The link under the cursor, as the popover opens: `address` seeds the address field (the
     * popover then opens on it), `value` marks the current pick in the shop picker.
     */
    seed: (editor: Editor) => { address: string; value: LinkValue | null };
    /** What the merchant typed in the address field: a link to set, `remove` (empty) or `invalid`. */
    fromAddress: (raw: string) => LinkWrite | "remove" | "invalid";
    /** A target picked in the shop picker, or the address to hand to the field when it cannot be stored. */
    fromPick: (link: LinkValue, target: LinkTarget | null) => LinkWrite | { address: string };
    /** The `RichTextEditor` message shown under an address the codec refuses. */
    invalidMessage: "linkInvalid" | "linkInvalidWeb";
}

/**
 * The description's links: a plain `href` (`https://…`, `mailto:`, `tel:`, a site path). A picked
 * target becomes its id-based route (`/category/12`), which the storefront redirects to the slug.
 */
export const HREF_LINK_CODEC: LinkCodec = {
    seed: (editor) => ({ address: (editor.getAttributes("link").href as string | undefined) ?? "", value: null }),
    fromAddress: (raw) => {
        const result = normalizeLinkHref(raw);
        if (result.kind !== "set") return result.kind;
        return { attrs: { href: result.href }, text: linkDisplayText(result.href) };
    },
    fromPick: (link, target) => {
        const href = richTextHref(link, target);
        const result = href === null ? null : normalizeLinkHref(href);
        if (result?.kind !== "set") return { address: href ?? "" };
        return { attrs: { href: result.href }, text: target?.label || linkDisplayText(result.href) };
    },
    invalidMessage: "linkInvalid",
};

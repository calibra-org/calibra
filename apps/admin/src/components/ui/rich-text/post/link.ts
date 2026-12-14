import { type LinkValue, parseLinkInput, readLink, stableHref } from "@raayti/links";
import Link from "@tiptap/extension-link";

import { storefrontHosts } from "#/components/link-picker/href";
import { linkDisplayText } from "#/components/ui/rich-text-link";
import type { LinkCodec } from "#/components/ui/rich-text/core/link-codec";

/** The storefront origin the admin was built with: a pasted address on it becomes a shop link. */
const SHOP_HOSTS = storefrontHosts(process.env.NEXT_PUBLIC_STOREFRONT_URL ?? "");

/**
 * The link a raw address stands for in a post: a shop path or one of the shop's own URLs becomes
 * the matching structured link (`/category/12` → category 12; a slug path stays a `path` link), any
 * other `http(s)` address an external `url` link. `null` for anything else (`mailto:`, `tel:`,
 * `javascript:`): a post link must be a `LinkValue` the server's `readLink` accepts.
 */
export function linkFromAddress(raw: string | null | undefined): LinkValue | null {
    if (!raw) return null;
    const parsed = parseLinkInput(raw, { shopHosts: SHOP_HOSTS });
    return parsed.type === "invalid" ? null : parsed.link;
}

/**
 * The `href` the editor draws for a post link (never stored): the address of a `url` / `path` link,
 * the id route of an entity (`/product/7`), or `null` when the kind has neither (a collection).
 */
export function linkHref(link: LinkValue | null | undefined): string | null {
    if (!link) return null;
    if (link.kind === "url" || link.kind === "path") return link.href;
    return stableHref(link);
}

/** The structured link a copied link carries (`data-link`), so a copy and paste inside the editor keeps it. */
function linkFromData(element: HTMLElement): LinkValue | null {
    const raw = element.getAttribute("data-link");
    if (raw === null) return null;
    try {
        return readLink(JSON.parse(raw));
    } catch {
        return null;
    }
}

/**
 * The post's link mark: `@tiptap/extension-link` with a `link` attribute holding the
 * {@link LinkValue} that is stored. `href` stays an editor-only attribute (what the text shows and
 * what autolink / paste fill in); `stripEditorOnly` keeps the `link`, or reads one from a bare
 * `href`. Only addresses a post can store are linked while typing or pasting.
 */
export const PostLink = Link.extend({
    addAttributes() {
        return {
            ...this.parent?.(),
            href: {
                default: null,
                parseHTML: (element: HTMLElement) => element.getAttribute("href"),
                renderHTML: (attributes: Record<string, unknown>) => ({
                    href: (attributes.href as string | null) ?? linkHref(readLink(attributes.link)),
                }),
            },
            link: {
                default: null,
                parseHTML: (element: HTMLElement) => linkFromData(element) ?? linkFromAddress(element.getAttribute("href")),
                renderHTML: (attributes: Record<string, unknown>) =>
                    attributes.link ? { "data-link": JSON.stringify(attributes.link) } : {},
            },
        };
    },
}).configure({
    openOnClick: false,
    defaultProtocol: "https",
    HTMLAttributes: { rel: "noopener nofollow", target: "_blank" },
    isAllowedUri: (url) => linkFromAddress(url) !== null,
});

/** The mark attributes the link control writes for `link`. */
function writeLink(link: LinkValue, text: string) {
    return { attrs: { link, href: linkHref(link) }, text };
}

/**
 * How the post's link control stores a link: the shop picker's {@link LinkValue} as it is, and a
 * typed address through {@link linkFromAddress} (only `http(s)` and shop paths). Opening on an
 * entity link shows the picker with it marked; on an address link, the address field.
 */
export const POST_LINK_CODEC: LinkCodec = {
    seed: (editor) => {
        const attrs = editor.getAttributes("link");
        const link = readLink(attrs.link) ?? linkFromAddress(attrs.href as string | undefined);
        if (link === null) return { address: "", value: null };
        if (link.kind === "url" || link.kind === "path") return { address: link.href, value: link };
        return { address: "", value: link };
    },
    fromAddress: (raw) => {
        if (raw.trim() === "") return "remove";
        const link = linkFromAddress(raw);
        if (link === null) return "invalid";
        return writeLink(link, linkDisplayText(linkHref(link) ?? raw.trim()));
    },
    /** A picked target always has a label; the address (or `…`) only guards against an empty text node. */
    fromPick: (link, target) => writeLink(link, target?.label || linkDisplayText(linkHref(link) ?? target?.path ?? "") || "…"),
    invalidMessage: "linkInvalidWeb",
};

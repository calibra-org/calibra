import type { RichBlock, RichDoc, RichRun } from "@calibra/composer";
import type { LinkValue } from "@calibra/links";
import { createElement, Fragment, type ReactNode } from "react";

import { blockShows, headingAnchor } from "./rich-model";

/**
 * Structured rich text (`RichDoc`, the `rich_text` field) as React, for every template. No markup is
 * ever stored and none is produced from strings: runs render as React text nodes (their edge spaces
 * kept), marks as `<strong>` / `<em>`, links through the template's own link component with the URL
 * the caller resolves from the page's refs (`hrefOf` → `null` renders the text without an anchor:
 * a link to a page that is not live is never shown). No `dangerouslySetInnerHTML`.
 *
 * Tailwind scans each template's own folders only, so the classes come from the template
 * ({@link RichTextClasses}). Written with `createElement` (no JSX) so the unit tests render it
 * under Node's type stripping.
 */
export interface RichTextClasses {
    root?: string;
    h2?: string;
    h3?: string;
    p?: string;
    quote?: string;
    ul?: string;
    ol?: string;
    li?: string;
    hr?: string;
    link?: string;
}

export interface RichTextProps {
    doc: RichDoc;
    /** Prefix of the heading anchors (`{prefix}h-{index}`): the section id keeps two sections apart. */
    anchorPrefix: string;
    hrefOf: (link: LinkValue) => string | null;
    renderLink: (props: { href: string; className?: string; children: ReactNode; key: string }) => ReactNode;
    classes: RichTextClasses;
    /**
     * Composer edit mode only: the setting this text renders (`<section id>:<field>`). The root then
     * carries what the canvas frame needs to edit the text in place (the document it shows, its
     * classes, anchor prefix and language), and an empty sibling slot the frame mounts its editor in
     * (`data-cmp-rich-slot`), so React's own nodes are never rewritten. Shoppers never get it.
     */
    editKey?: string;
    /** With `editKey`: the language of the document shown (`""` when nothing is written yet). */
    docLocale?: string;
    /** With `editKey`: what the root shows when the document has no blocks (the empty-section placeholder). */
    empty?: ReactNode;
}

const h = createElement;

function runs(list: readonly RichRun[], keyPrefix: string, props: RichTextProps): ReactNode[] {
    return list.map((run, index) => {
        const key = `${keyPrefix}-${index}`;
        let node: ReactNode = run.text;
        if (run.marks?.includes("i")) node = h("em", null, node);
        if (run.marks?.includes("b")) node = h("strong", { className: "font-bold" }, node);
        const href = run.link ? props.hrefOf(run.link) : null;
        if (href) return props.renderLink({ href, className: props.classes.link, children: node, key });
        return h(Fragment, { key }, node);
    });
}

function block(item: RichBlock, index: number, props: RichTextProps): ReactNode {
    const { classes } = props;
    const key = String(index);
    switch (item.t) {
        case "h2":
        case "h3":
            return h(item.t, { key, id: headingAnchor(props.anchorPrefix, index), className: classes[item.t] }, item.text);
        case "p":
            return h("p", { key, className: classes.p }, ...runs(item.runs, `b${index}`, props));
        case "quote":
            return h("blockquote", { key, className: classes.quote }, ...runs(item.runs, `b${index}`, props));
        case "hr":
            return h("hr", { key, className: classes.hr });
        case "ul":
        case "ol":
            return h(
                item.t,
                { key, className: classes[item.t] },
                item.items.map((entry, at) =>
                    h("li", { key: at, className: classes.li }, ...runs(entry, `b${index}-${at}`, props)),
                ),
            );
        default:
            return null;
    }
}

/** The document's blocks (empty ones skipped) inside one root element. */
export function RichText(props: RichTextProps): ReactNode {
    const shown = props.doc.blocks.filter(blockShows);
    const blocks = props.doc.blocks.map((item, index) => (blockShows(item) ? block(item, index, props) : null));
    if (!props.editKey) return h("div", { className: props.classes.root }, blocks);
    return h(
        Fragment,
        null,
        h(
            "div",
            {
                className: props.classes.root,
                "data-cmp-rich": props.editKey,
                "data-cmp-rich-doc": JSON.stringify(props.doc),
                "data-cmp-rich-classes": JSON.stringify(props.classes),
                "data-cmp-rich-prefix": props.anchorPrefix,
                "data-cmp-rich-locale": props.docLocale ?? "",
            },
            shown.length > 0 ? blocks : props.empty,
        ),
        h("div", { "data-cmp-rich-slot": props.editKey }),
    );
}

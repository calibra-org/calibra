import type { RichBlock, RichDoc, RichRun } from "@calibra/composer";
import type { LinkValue } from "@calibra/links";
import { createElement, Fragment, type ReactNode } from "react";

import { blockHasText, headingAnchor } from "./rich-model";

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
    link?: string;
}

export interface RichTextProps {
    doc: RichDoc;
    /** Prefix of the heading anchors (`{prefix}h-{index}`): the section id keeps two sections apart. */
    anchorPrefix: string;
    hrefOf: (link: LinkValue) => string | null;
    renderLink: (props: { href: string; className?: string; children: ReactNode; key: string }) => ReactNode;
    classes: RichTextClasses;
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
    return h(
        "div",
        { className: props.classes.root },
        props.doc.blocks.map((item, index) => (blockHasText(item) ? block(item, index, props) : null)),
    );
}

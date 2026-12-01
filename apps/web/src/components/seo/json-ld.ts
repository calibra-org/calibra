import { createElement, type ReactNode } from "react";

/**
 * The one way the storefront emits JSON-LD, in both templates. `JSON.stringify` alone is not safe
 * inside `<script>`: a merchant text holding `</script>` would end the element. Every `<` is written
 * as its JSON escape (`<`), so no tag can ever start inside the data. Written with
 * `createElement` (no JSX) so the escaping is unit-tested.
 */
export function jsonLdText(data: unknown): string {
    return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function JsonLd({ data }: { data: unknown }): ReactNode {
    return createElement("script", { type: "application/ld+json", dangerouslySetInnerHTML: { __html: jsonLdText(data) } });
}

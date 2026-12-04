import { jsonLdText } from "@raayti/shared/json-ld";
import { createElement, type ReactNode } from "react";

export { jsonLdText };

/**
 * The one way the storefront emits JSON-LD, in both templates. The escaping (every `<` as its JSON
 * escape, so merchant text holding `</script>` cannot end the element) lives in
 * `@raayti/shared/json-ld`, shared with the marketing site. Written with `createElement` (no JSX)
 * so the element is unit-tested.
 */
export function JsonLd({ data }: { data: unknown }): ReactNode {
    return createElement("script", { type: "application/ld+json", dangerouslySetInnerHTML: { __html: jsonLdText(data) } });
}

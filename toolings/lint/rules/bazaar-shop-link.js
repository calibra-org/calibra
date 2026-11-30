/**
 * Bazaar links go through `ShopLink` (`templates/bazaar/ui/link.tsx`), never the bare locale-aware
 * `Link` from `#/lib/i18n/navigation` or `next/link`. A raw `Link` prefetches its route the moment it
 * scrolls into view: on a grid of product cards that is one server render per card. It also skips
 * the shared concurrency gate and the Save-Data check, and it can prefetch the cart, the account or
 * a Composer frame page. `ShopLink` itself is the one exemption (scoped in `.oxlintrc.json`).
 * Type-only imports are erased and stay allowed.
 */
const NAVIGATION = new Set(["#/lib/i18n/navigation", "next/link"]);

/** The exported or imported name of a specifier (an identifier, or a string literal name). */
function nameOf(node) {
    return node.type === "Literal" ? node.value : node.name;
}

function importsLink(node) {
    if (node.importKind === "type") return false;
    const values = node.specifiers.filter((spec) => spec.type !== "ImportSpecifier" || spec.importKind !== "type");
    if (node.source.value === "next/link") return values.length > 0;
    return values.some((spec) => spec.type === "ImportSpecifier" && nameOf(spec.imported) === "Link");
}

function reexportsLink(node) {
    if (node.exportKind === "type") return false;
    return node.specifiers.some((spec) => spec.exportKind !== "type" && ["Link", "default"].includes(nameOf(spec.local)));
}

export default {
    meta: {
        type: "problem",
        docs: { description: "Bazaar links use `ShopLink`, never the raw `Link` (prefetch policy)." },
        messages: {
            forbidden:
                "Use `ShopLink` from `#/templates/bazaar/ui/link` instead of `Link` from `{{source}}`: it prefetches on intent through the shared gate, never on sight.",
        },
    },
    create(context) {
        const report = (node) => context.report({ node, messageId: "forbidden", data: { source: node.source.value } });
        const fromNavigation = (node) => typeof node.source?.value === "string" && NAVIGATION.has(node.source.value);
        return {
            ImportDeclaration(node) {
                if (fromNavigation(node) && importsLink(node)) report(node);
            },
            ExportNamedDeclaration(node) {
                if (fromNavigation(node) && reexportsLink(node)) report(node);
            },
            ExportAllDeclaration(node) {
                if (fromNavigation(node) && node.exportKind !== "type") report(node);
            },
        };
    },
};

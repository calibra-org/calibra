/**
 * A star (a rating, a favourite, a default / pinned item) has its own meaning and its own colour
 * token, `star` (`fill-star text-star`). Painting it with a status tone (`text-warning`,
 * `fill-warning-dot`, `text-amber-…`) says "warning" in code and ties the two together, so a
 * re-theme of warnings would recolour every rating and favourite.
 *
 * Flags a `…Star` element (lucide `Star`, `StarIcon`, `StarHalf`, …) whose `className` holds a
 * status or raw yellow / amber colour utility in any string inside it, including through `cn(…)`.
 */

const STATUS_COLOUR = /^!?(fill|text|stroke)-(warning|success|danger|info|amber|yellow|orange)(-[\w-]+)?(\/\d+)?$/;

/** The first utility in `text` (variants included, e.g. `hover:text-amber-500`) that paints with a status tone. */
function statusUtility(text) {
    for (const token of text.split(/\s+/)) {
        if (STATUS_COLOUR.test(token.split(":").pop() ?? "")) return token;
    }
    return null;
}

/** The element's last name segment: `Star` for `<Icons.Star>`. */
function elementName(name) {
    if (name.type === "JSXIdentifier") return name.name;
    if (name.type === "JSXMemberExpression") return name.property.name;
    return "";
}

/** Every static string inside an attribute value (literals, template quasis, `cn(…)` arguments). */
function strings(node, out = []) {
    if (!node || typeof node !== "object") return out;
    if (node.type === "Literal" && typeof node.value === "string") out.push(node.value);
    else if (node.type === "TemplateLiteral") for (const quasi of node.quasis) out.push(quasi.value.cooked ?? "");
    for (const key of Object.keys(node)) {
        if (key === "parent" || key === "loc" || key === "range") continue;
        const value = node[key];
        if (Array.isArray(value)) for (const child of value) strings(child, out);
        else if (value && typeof value === "object" && typeof value.type === "string") strings(value, out);
    }
    return out;
}

export default {
    meta: {
        type: "problem",
        docs: { description: "Stars use the `star` colour token, never a status tone." },
        messages: {
            statusTone:
                "`{{utility}}` paints a star with a status colour. Stars mean rated / favourite, not warning: use `fill-star text-star` (or the shared `RatingStars`).",
        },
        schema: [],
    },
    create(context) {
        return {
            JSXOpeningElement(node) {
                if (!/Star/.test(elementName(node.name))) return;
                const attribute = node.attributes.find((a) => a.type === "JSXAttribute" && a.name.name === "className");
                if (!attribute) return;
                for (const text of strings(attribute.value)) {
                    const utility = statusUtility(text);
                    if (utility !== null) {
                        context.report({ node: attribute, messageId: "statusTone", data: { utility } });
                        return;
                    }
                }
            },
        };
    },
};

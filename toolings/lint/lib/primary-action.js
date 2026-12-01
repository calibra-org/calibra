/**
 * Shared detection for the action-hierarchy rules (`single-primary-action`, `no-primary-in-chrome`;
 * spec `apps/admin/docs/design-system.md` §5, §7.1).
 *
 * Panel-kit's `Button` defaults to `secondary`, so every filled primary in the code is an explicit
 * literal: `variant="primary"` (or the deprecated `variant="default"`) on a button element, a
 * conditional whose branch is one of those, or `buttonVariants({ variant: "primary" })`. A `tone`
 * other than `default` makes it a toned fill (a danger confirm), not the view's primary.
 */

/** JSX elements that render panel-kit's button. */
export const BUTTON_ELEMENTS = new Set(["Button", "ButtonRoot", "IconButton"]);

/** Variant literals that paint the filled primary. `default` is the deprecated alias. */
export const PRIMARY_VARIANTS = new Set(["primary", "default"]);

/**
 * Overlay surfaces that are their own scope with their own single primary (a dialog confirm, a
 * popover's Apply). Matched against the element name, dotted names included (`Popover.Popup`).
 */
export const OVERLAY_NAME = /Dialog|Sheet|Drawer|Popover|Popup|Menu|AlertDialog|Confirm/;

/** `Foo` or `Foo.Bar` for a JSX element name; `null` for anything else. */
export function jsxName(name) {
    if (name === null || name === undefined) return null;
    if (name.type === "JSXIdentifier") return name.name;
    if (name.type === "JSXMemberExpression") {
        const object = jsxName(name.object);
        return object === null ? null : `${object}.${name.property.name}`;
    }
    return null;
}

function stringLiteral(node) {
    if (node === null || node === undefined) return null;
    if (node.type === "Literal" && typeof node.value === "string") return node;
    if (node.type === "TemplateLiteral" && node.expressions.length === 0) {
        return { ...node, value: node.quasis[0]?.value.cooked ?? "" };
    }
    return null;
}

/**
 * The string literals a `variant` value can take, as `{ node, value }` pairs: a plain literal, the
 * branches of a conditional (nested too), or the sides of a `??` / `||` fallback. An identifier or a
 * call is unknown and yields nothing — the runtime audit (§7.2) covers those.
 */
export function variantLiterals(expression) {
    if (expression === null || expression === undefined) return [];
    const literal = stringLiteral(expression);
    if (literal !== null) return [{ node: expression, value: literal.value }];
    if (expression.type === "JSXExpressionContainer") return variantLiterals(expression.expression);
    if (expression.type === "ConditionalExpression") {
        return [...variantLiterals(expression.consequent), ...variantLiterals(expression.alternate)];
    }
    if (expression.type === "LogicalExpression") {
        return [...variantLiterals(expression.left), ...variantLiterals(expression.right)];
    }
    if (expression.type === "TSAsExpression" || expression.type === "TSSatisfiesExpression") {
        return variantLiterals(expression.expression);
    }
    return [];
}

/** True when a `tone` value is a literal other than `default` (a toned fill, not the page primary). */
function isToned(value) {
    if (value === null || value === undefined) return false;
    const literals = variantLiterals(value);
    if (literals.length === 0) return false;
    return literals.every((entry) => entry.value !== "default");
}

function attribute(opening, name) {
    return opening.attributes.find(
        (attr) => attr.type === "JSXAttribute" && attr.name.type === "JSXIdentifier" && attr.name.name === name,
    );
}

/**
 * Describe a button element's rank: `{ primary, literals }`, where `literals` are the `variant`
 * literals found (for the deprecated-default report) and `primary` says whether it can render as the
 * view's primary. `null` when the element is not a panel-kit button.
 */
export function describeButtonElement(opening) {
    const name = jsxName(opening.name);
    if (name === null || !BUTTON_ELEMENTS.has(name.split(".").pop())) return null;
    const variantAttr = attribute(opening, "variant");
    const literals = variantAttr === undefined ? [] : variantLiterals(variantAttr.value);
    const toneAttr = attribute(opening, "tone");
    const toned = toneAttr !== undefined && isToned(toneAttr.value);
    const primary = !toned && literals.some((entry) => PRIMARY_VARIANTS.has(entry.value));
    return { primary, literals };
}

/** Describe a `buttonVariants({ variant, tone })` call the same way; `null` for any other call. */
export function describeButtonVariantsCall(call) {
    if (call.callee.type !== "Identifier" || call.callee.name !== "buttonVariants") return null;
    const options = call.arguments[0];
    if (options === undefined || options.type !== "ObjectExpression") return { primary: false, literals: [] };
    const prop = (key) =>
        options.properties.find(
            (entry) => entry.type === "Property" && !entry.computed && (entry.key.name ?? entry.key.value) === key,
        );
    const variant = prop("variant");
    const literals = variant === undefined ? [] : variantLiterals(variant.value);
    const tone = prop("tone");
    const toned = tone !== undefined && isToned(tone.value);
    return { primary: !toned && literals.some((entry) => PRIMARY_VARIANTS.has(entry.value)), literals };
}

/**
 * True when the node sits inside an overlay surface: a JSX element named like a dialog, sheet,
 * popover or menu, or a prop (`render`, `footer`, …) of one.
 */
export function insideOverlay(node) {
    for (let current = node.parent; current !== null && current !== undefined; current = current.parent) {
        if (current.type === "JSXElement" || current.type === "JSXOpeningElement") {
            const opening = current.type === "JSXElement" ? current.openingElement : current;
            const name = jsxName(opening.name);
            if (name !== null && OVERLAY_NAME.test(name)) return true;
        }
    }
    return false;
}

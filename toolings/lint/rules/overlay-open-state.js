/**
 * An overlay's `open` prop is a real "requested open" flag, never something that makes its exit
 * animation impossible. Two shapes break it silently, and both look fine until you watch a dialog
 * close:
 *
 * - `open` / `open={true}` — the root is mounted already open, so it is always rendered behind a
 *   condition (`{editing ? <Sheet open … /> : null}`). Clearing the condition unmounts the root on the
 *   spot: no exit animation, ever.
 * - `open={x !== null}` (also `!= null`, `!== undefined`, `Boolean(x)`, `!!x`) — the overlay's content
 *   is read from `x`, which the close handler clears in the same render, so the popup animates out
 *   blank (or with a fallback title) while Base UI still shows it.
 *
 * Drive such overlays with the payload controller instead: `useOverlay()` in the bazaar
 * (`templates/bazaar/ui/overlay.ts`) or `OverlayTarget` / `useOverlayTarget()` in
 * `@calibra/panel-kit/motion`. Both keep the payload until the exit animation has finished.
 *
 * Only a capitalized JSX element (a component) is checked; `<details open>` and other intrinsic
 * elements are HTML, not overlays. An element that also carries `inline` (Base UI's inline
 * Autocomplete / Combobox list rendered inside some other popup) is not an overlay either: it has
 * no exit animation of its own, so a permanent `open` is correct there.
 */

/** True when the element carries a bare or truthy `inline` attribute. */
function isInline(element) {
    return element.attributes.some(
        (attribute) =>
            attribute.type === "JSXAttribute" &&
            attribute.name.type === "JSXIdentifier" &&
            attribute.name.name === "inline" &&
            (attribute.value === null ||
                (attribute.value.type === "JSXExpressionContainer" &&
                    attribute.value.expression.type === "Literal" &&
                    attribute.value.expression.value === true)),
    );
}

/** A `<Foo>` or `<Foo.Bar>` element: a component, not an intrinsic HTML element. */
function isComponent(name) {
    if (name.type === "JSXMemberExpression") return true;
    return name.type === "JSXIdentifier" && /^[A-Z]/.test(name.name);
}

const isNullish = (node) =>
    (node.type === "Literal" && node.value === null) || (node.type === "Identifier" && node.name === "undefined");

/** `x !== null`, `null != x`, `x !== undefined`, `Boolean(x)`, `!!x`: "open while x is set". */
function isPresenceCheck(node) {
    if (node.type === "BinaryExpression" && (node.operator === "!==" || node.operator === "!=")) {
        return isNullish(node.left) || isNullish(node.right);
    }
    if (node.type === "CallExpression") {
        return node.callee.type === "Identifier" && node.callee.name === "Boolean" && node.arguments.length === 1;
    }
    return (
        node.type === "UnaryExpression" &&
        node.operator === "!" &&
        node.argument.type === "UnaryExpression" &&
        node.argument.operator === "!"
    );
}

export default {
    meta: {
        type: "problem",
        docs: { description: "Keep overlay `open` a real open flag so the exit animation can play with its content." },
        messages: {
            alwaysOpen:
                "An overlay mounted with `open` always set can only close by unmounting, which cuts its exit animation. Drive it with `useOverlay()` (bazaar) or `OverlayTarget` (panel-kit) and pass the controller's `open`.",
            fromPayload:
                "`open` derived from a nullable value blanks the overlay while it animates out (its content is read from the value the close handler clears). Use `useOverlay()` (bazaar) or `OverlayTarget` (panel-kit), which keeps the payload until the exit animation ends.",
        },
    },
    create(context) {
        return {
            JSXAttribute(node) {
                if (node.name.type !== "JSXIdentifier" || node.name.name !== "open") return;
                const element = node.parent;
                if (element?.type !== "JSXOpeningElement" || !isComponent(element.name) || isInline(element)) return;
                if (node.value === null) {
                    context.report({ node, messageId: "alwaysOpen" });
                    return;
                }
                if (node.value.type !== "JSXExpressionContainer") return;
                const expression = node.value.expression;
                if (expression.type === "Literal" && expression.value === true) {
                    context.report({ node, messageId: "alwaysOpen" });
                    return;
                }
                if (isPresenceCheck(expression)) context.report({ node, messageId: "fromPayload" });
            },
        };
    },
};

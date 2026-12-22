/**
 * A button the person cannot use says why. A native `disabled` button takes no hover and no focus, so
 * a `<Button disabled={name === ""}>` is a grey dead end: nothing on it, nor around it, tells the
 * person what is missing. `disabledReason` on the panel-kit button makes it unavailable and shows the
 * reason on hover, focus and tap.
 *
 * Flags `disabled` on `Button` / `ButtonRoot` / `IconButton` / `ToggleButton` from the panel's button
 * module (aliases and namespace imports included), unless the expression only says that a request is
 * in flight (`create.isPending`, `busy !== null`, `saving || deleting`), which explains itself and
 * should usually be `isLoading` on the pressed button. A bare `disabled`, a forwarded `disabled` prop
 * and a mixed expression (`isPending || name === ""`) are flagged: the condition moves into the
 * reason. A self-evident end (previous on the first page, zoom at its limit) disables the rule with
 * that reason.
 */

const BUTTONS = new Set(["Button", "ButtonRoot", "IconButton", "ToggleButton"]);

/** Modules that export the shared button: panel-kit itself and the apps' re-export of it. */
function isButtonSource(source) {
    return source === "@raayti/panel-kit" || source === "@raayti/panel-kit/button" || source === "#/components/ui/button";
}

/** A name whose last word says something is running now: `isPending`, `busy`, `previewLoading`, `rollbackingId`. */
const IN_FLIGHT =
    /(?:^|[a-z_])(?:pending|busy|loading|saving|submitting|sending|resending|deleting|uploading|adding|cancelling|exiting|exporting|fetching|refetching|retrying|resolving|checking|rollbacking|marking)(?:nextpage|more|id|to|action|completed)?$/i;

/** The expression without TypeScript casts and parentheses-like wrappers. */
function unwrap(node) {
    let current = node;
    while (
        current?.type === "TSAsExpression" ||
        current?.type === "TSNonNullExpression" ||
        current?.type === "TSSatisfiesExpression" ||
        current?.type === "ChainExpression" ||
        current?.type === "ParenthesizedExpression"
    ) {
        current = current.expression;
    }
    return current;
}

/** Whether the value named by `node` is in-flight state, judged by the last name of the path. */
function namesFlight(node) {
    const value = unwrap(node);
    if (value?.type === "Identifier") return IN_FLIGHT.test(value.name);
    if (value?.type === "MemberExpression" && !value.computed) return IN_FLIGHT.test(value.property.name);
    if (value?.type === "CallExpression") return namesFlight(value.callee);
    return false;
}

function isEmptyLiteral(node) {
    return (node.type === "Literal" && (node.value === null || node.value === false)) || node.name === "undefined";
}

/** True when the expression can only be true while something is in flight. */
function isInFlight(node) {
    const value = unwrap(node);
    if (value === undefined || value === null) return false;
    if (value.type === "Literal") return value.value === false;
    if (value.type === "LogicalExpression") {
        /** `a && isPending` implies in flight; `a || isPending` does only when `a` does too. */
        return value.operator === "&&"
            ? isInFlight(value.left) || isInFlight(value.right)
            : isInFlight(value.left) && isInFlight(value.right);
    }
    if (value.type === "BinaryExpression") {
        const left = unwrap(value.left);
        const right = unwrap(value.right);
        if (!namesFlight(left)) return false;
        /** `busy !== null` is "something runs"; `busy === "send"` is "this runs"; `busy === null` is idle. */
        if (value.operator === "!==" || value.operator === "!=") return isEmptyLiteral(right);
        if (value.operator === "===" || value.operator === "==") return !isEmptyLiteral(right);
        return false;
    }
    return namesFlight(value);
}

export default {
    meta: {
        type: "problem",
        docs: { description: "A disabled button says why through `disabledReason`, unless a request is in flight." },
        messages: {
            silent: 'This `<{{name}}>` is disabled without saying why. Pass `disabledReason={condition ? t("…") : undefined}` instead of `disabled` (it disables the button and shows the reason on hover, focus and tap); keep `disabled` / `isLoading` for a request in flight. A self-evident end (previous on the first page): `oxlint-disable-next-line raayti/disabled-says-why -- <why>`.',
        },
    },
    create(context) {
        /** Local name → exported name, for the buttons this file imports. */
        const buttons = new Map();
        const namespaces = new Set();

        /** The button a JSX tag names (`Button`, an alias, `Kit.Button`), or `null`. */
        const buttonName = (tag) => {
            if (tag.type === "JSXIdentifier") return buttons.get(tag.name) ?? null;
            if (tag.type === "JSXMemberExpression" && namespaces.has(tag.object.name) && BUTTONS.has(tag.property.name)) {
                return tag.property.name;
            }
            return null;
        };

        return {
            ImportDeclaration(node) {
                if (!isButtonSource(node.source.value)) return;
                for (const spec of node.specifiers) {
                    if (spec.type === "ImportNamespaceSpecifier") namespaces.add(spec.local.name);
                    if (spec.type !== "ImportSpecifier") continue;
                    const imported = spec.imported.name ?? spec.imported.value;
                    if (BUTTONS.has(imported)) buttons.set(spec.local.name, imported);
                }
            },
            JSXOpeningElement(node) {
                const name = buttonName(node.name);
                if (name === null) return;
                const attribute = node.attributes.find((attr) => attr.type === "JSXAttribute" && attr.name.name === "disabled");
                if (attribute === undefined) return;
                const value = attribute.value;
                if (value?.type === "JSXExpressionContainer" && isInFlight(value.expression)) return;
                context.report({ node: attribute, messageId: "silent", data: { name } });
            },
        };
    },
};

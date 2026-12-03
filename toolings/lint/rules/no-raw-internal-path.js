/**
 * Links come from the app's route table, never a path string. Each frontend declares its pages once
 * (`src/lib/routes.ts`, built on `@raayti/shared/routes`) and every link names an entry:
 * `routes.coupons.detail.generate({ id })`. A hand-written `"/coupons"` or `` `/coupons/${id}` ``
 * goes stale silently when a page moves, skips the parameter encoding (a `/` or `?` in a value
 * becomes a different URL), and bypasses the TableView grammar a list reads its filters from.
 *
 * Flagged: a string or template literal that starts with a single `/` reaching
 *
 * - a JSX `href` attribute (`<Link>`, `<a>`, any component), or an `href` property (nav configs,
 *   `redirect({ href, locale })`, `{ pathname: "/x" }` objects passed as an href);
 * - `router.push` / `router.replace` / `router.prefetch` (any callee object whose name ends in `router`);
 * - `redirect`, `permanentRedirect`, `revalidatePath`.
 *
 * Through conditionals, `??` / `||`, `+` concatenation and `as` casts. Allowed: absolute URLs,
 * protocol-relative and `mailto:` / `tel:` links, `#anchors`, query-only `?…` hrefs, and same-origin
 * host routes under `/api/` (route handlers are not pages).
 */
const NAVIGATION_CALLS = new Set(["redirect", "permanentRedirect", "revalidatePath"]);
const ROUTER_METHODS = new Set(["push", "replace", "prefetch"]);

/** Whether `text` (the literal's leading static part) is a path into this app's pages. */
function isInternalPath(text) {
    if (typeof text !== "string" || !text.startsWith("/")) return false;
    if (text.startsWith("//") || text.startsWith("/\\")) return false;
    return !text.startsWith("/api/") && text !== "/api";
}

/** The literal nodes an expression can evaluate to whose leading text is a raw internal path. */
function rawPaths(node, out = []) {
    if (node === null || node === undefined) return out;
    switch (node.type) {
        case "Literal":
            if (isInternalPath(node.value)) out.push(node);
            break;
        case "TemplateLiteral":
            if (isInternalPath(node.quasis[0]?.value.cooked)) out.push(node);
            break;
        case "ConditionalExpression":
            rawPaths(node.consequent, out);
            rawPaths(node.alternate, out);
            break;
        case "LogicalExpression":
            rawPaths(node.left, out);
            rawPaths(node.right, out);
            break;
        case "BinaryExpression":
            if (node.operator === "+") rawPaths(node.left, out);
            break;
        case "TSAsExpression":
        case "TSSatisfiesExpression":
        case "TSNonNullExpression":
        case "TSTypeAssertion":
        case "ParenthesizedExpression":
        case "ChainExpression":
            rawPaths(node.expression, out);
            break;
        case "ObjectExpression":
            for (const property of node.properties) {
                if (property.type === "Property" && keyName(property) === "pathname") rawPaths(property.value, out);
            }
            break;
        default:
            break;
    }
    return out;
}

function keyName(property) {
    if (property.computed) return null;
    if (property.key.type === "Identifier") return property.key.name;
    if (property.key.type === "Literal") return String(property.key.value);
    return null;
}

/** The trailing name of a callee object (`router`, `this.router`, `nav.router` → its last identifier). */
function objectName(node) {
    if (node.type === "Identifier") return node.name;
    if (node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier") return node.property.name;
    return null;
}

function calleeName(callee) {
    if (callee.type === "Identifier") return callee.name;
    if (callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier")
        return callee.property.name;
    return null;
}

function isNavigationCall(node) {
    const { callee } = node;
    if (callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier") {
        const owner = objectName(callee.object);
        if (ROUTER_METHODS.has(callee.property.name) && owner !== null && /router$/i.test(owner)) return true;
    }
    const name = calleeName(callee);
    return name !== null && NAVIGATION_CALLS.has(name);
}

export default {
    meta: {
        type: "problem",
        docs: { description: "Internal links come from the app's route table (`#/lib/routes`), never a path string." },
        messages: {
            raw: "Link through the route table instead of the path string {{path}}: `routes.<page>.generate(params, search)` from `#/lib/routes` (see packages/shared/src/routes/README.md).",
        },
    },
    create(context) {
        const report = (node) => {
            const text = node.type === "Literal" ? String(node.value) : `\`${node.quasis[0]?.value.raw ?? ""}…\``;
            context.report({
                node,
                messageId: "raw",
                data: { path: JSON.stringify(text.length > 60 ? `${text.slice(0, 57)}…` : text) },
            });
        };
        const check = (expression) => {
            for (const node of rawPaths(expression)) report(node);
        };
        return {
            JSXAttribute(node) {
                if (node.name.type !== "JSXIdentifier" || node.name.name !== "href" || node.value === null) return;
                if (node.value.type === "Literal") check(node.value);
                else if (node.value.type === "JSXExpressionContainer") check(node.value.expression);
            },
            Property(node) {
                if (keyName(node) === "href") check(node.value);
            },
            CallExpression(node) {
                if (isNavigationCall(node) && node.arguments.length > 0) check(node.arguments[0]);
            },
        };
    },
};

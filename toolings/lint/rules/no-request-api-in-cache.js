/**
 * A `'use cache'` / `'use cache: remote'` scope is shared by every visitor of the shop it is keyed
 * on. Reading the request inside it (cookies, headers, Draft Mode, the session, the ambient locale or
 * tenant) either fails at runtime or, worse, bakes one shopper's state into an entry everyone else is
 * served. The request's values must be read OUTSIDE and passed in as arguments (they then become part
 * of the cache key). `'use cache: private'` is per browser and may read cookies, so it is exempt.
 *
 * The rule flags calls to the request APIs, and to this app's wrappers around them, anywhere inside a
 * function (or module) whose directive prologue opts into a shared cache, including nested callbacks.
 */

/** Next's request APIs and the storefront helpers that read them. */
const REQUEST_APIS = new Set([
    "cookies",
    "headers",
    "draftMode",
    "connection",
    "getLocale",
    "getNow",
    "getTimeZone",
    "apiServer",
    "apiEditor",
    "hostTenantRef",
    "sessionToken",
    "cartToken",
    "editorToken",
    "currentTenant",
    "currentTenantRef",
    "requireTenant",
]);

/** Whether a statement list opens with a shared-cache directive. */
function opensSharedCache(statements) {
    for (const statement of statements ?? []) {
        if (statement.type !== "ExpressionStatement") break;
        const value = statement.directive ?? (statement.expression?.type === "Literal" ? statement.expression.value : undefined);
        if (typeof value !== "string") break;
        if (value === "use cache" || (value.startsWith("use cache:") && value.trim() !== "use cache: private")) return true;
    }
    return false;
}

function calleeName(callee) {
    if (callee.type === "Identifier") return callee.name;
    if (callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier")
        return callee.property.name;
    return null;
}

export default {
    meta: {
        type: "problem",
        docs: {
            description:
                "No request APIs (cookies, headers, Draft Mode, session, ambient locale/tenant) inside a shared `'use cache'` scope.",
        },
        messages: {
            forbidden:
                "`{{name}}()` reads the request inside a shared `'use cache'` scope: one visitor's state would be cached for everyone (or the render fails). Read it outside and pass the value in as an argument.",
        },
    },
    create(context) {
        let moduleCached = false;
        /** One entry per enclosing function: whether it opened a shared cache. */
        const stack = [];
        const enter = (node) => {
            const body = node.body?.type === "BlockStatement" ? node.body.body : null;
            stack.push(opensSharedCache(body));
        };
        const exit = () => {
            stack.pop();
        };
        return {
            Program(node) {
                moduleCached = opensSharedCache(node.body);
            },
            FunctionDeclaration: enter,
            "FunctionDeclaration:exit": exit,
            FunctionExpression: enter,
            "FunctionExpression:exit": exit,
            ArrowFunctionExpression: enter,
            "ArrowFunctionExpression:exit": exit,
            CallExpression(node) {
                if (!moduleCached && !stack.includes(true)) return;
                const name = calleeName(node.callee);
                if (name && REQUEST_APIS.has(name)) context.report({ node, messageId: "forbidden", data: { name } });
            },
        };
    },
};

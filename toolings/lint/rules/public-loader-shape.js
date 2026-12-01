/**
 * The public data layer (`apps/web/src/lib/data/public/**`, scoped in `.oxlintrc.json`) is the only
 * code whose results are shared between shoppers. Two invariants keep a shared entry from ever
 * answering the wrong shop or carrying one shopper's data:
 *
 * - **No request access at all.** The layer never imports the modules that read the request: Next's
 *   `next/headers`, next-intl's server helpers (the ambient locale), the session cookies, the
 *   session-bound SDK factory, the request-bound loaders, or the ambient tenant. Values come in as
 *   arguments.
 * - **The tenant is the first argument of every cached function** (`(tenant: TenantKey, …)`), so it is
 *   always part of the cache key: two shops can never share an entry by accident.
 */

/** Modules that read the request (or wrap something that does). */
const FORBIDDEN_SOURCES = new Set([
    "next/headers",
    "next-intl/server",
    "#/lib/session",
    "#/lib/api",
    "#/lib/data",
    "#/lib/tenant/current-tenant",
]);

function isCachedBody(statements) {
    for (const statement of statements ?? []) {
        if (statement.type !== "ExpressionStatement") break;
        const value = statement.directive ?? (statement.expression?.type === "Literal" ? statement.expression.value : undefined);
        if (typeof value !== "string") break;
        if (value === "use cache" || value.startsWith("use cache:")) return true;
    }
    return false;
}

function firstParamIsTenantKey(fn) {
    const first = fn.params[0];
    const annotation = first?.typeAnnotation?.typeAnnotation;
    return (
        annotation?.type === "TSTypeReference" &&
        annotation.typeName?.type === "Identifier" &&
        annotation.typeName.name === "TenantKey"
    );
}

export default {
    meta: {
        type: "problem",
        docs: { description: "Public cached loaders read no request API and take the tenant as their first argument." },
        messages: {
            forbiddenImport:
                "`{{source}}` reads the request; the public data layer is shared between shoppers. Pass the value in as an argument instead.",
            tenantFirst:
                "A cached public loader takes `tenant: TenantKey` as its first argument, so the shop is part of every cache key.",
        },
    },
    create(context) {
        const checkSource = (node) => {
            const source = node.source?.value;
            if (typeof source !== "string" || !FORBIDDEN_SOURCES.has(source)) return;
            if (node.importKind === "type" || node.exportKind === "type") return;
            context.report({ node, messageId: "forbiddenImport", data: { source } });
        };
        const checkFunction = (node) => {
            if (node.body?.type !== "BlockStatement" || !isCachedBody(node.body.body)) return;
            if (!firstParamIsTenantKey(node)) context.report({ node, messageId: "tenantFirst" });
        };
        return {
            ImportDeclaration: checkSource,
            ExportNamedDeclaration: checkSource,
            ExportAllDeclaration: checkSource,
            ImportExpression(node) {
                const source = node.source?.type === "Literal" ? node.source.value : null;
                if (typeof source === "string" && FORBIDDEN_SOURCES.has(source)) {
                    context.report({ node, messageId: "forbiddenImport", data: { source } });
                }
            },
            FunctionDeclaration: checkFunction,
            FunctionExpression: checkFunction,
            ArrowFunctionExpression: checkFunction,
        };
    },
};

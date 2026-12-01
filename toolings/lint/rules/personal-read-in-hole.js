/**
 * The bazaar's pages are cached shells with live holes (apps/web/docs/performance.md §8, §12). A
 * route component that reads the shopper's data (the session, the cart, orders, alerts, lists, …)
 * or the request's search params directly in its own body blocks the whole page: the route can no
 * longer be prerendered, and a client navigation waits for the API instead of showing the cached
 * shell at once. `next dev` reports it as a blocking-route "Instant" insight, but only on a page
 * someone visits, signed in, through the right navigation.
 *
 * The read belongs inside a hole: `ShopperHole` / `LiveHole` (`#/lib/live-hole`), or any component
 * rendered under `<Suspense>`. The rule flags, in the route component's own body and in
 * `generateMetadata` (never in nested functions, so the render callback of a hole is fine):
 *
 * - calls to the storefront's personal loaders (`#/lib/data`, `#/lib/account-data`,
 *   `#/lib/page-models/*`) and to `cookies()` / `headers()` / `connection()`;
 * - `await searchParams` (runtime data; read it inside the hole instead).
 *
 * A route that must block on purpose says so with `export const instant = false` and is skipped. So
 * is a page whose own segment has a `loading.tsx`: Next already streams it into that boundary, on a
 * load and on every navigation into the segment (the cart, the checkout, the listings).
 */
import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";

/** Loaders that read the shopper's session, cart or account, by module. */
const PERSONAL = {
    "#/lib/data": [
        "getCart",
        "loadCart",
        "getMe",
        "getOrders",
        "findOrderByNumber",
        "getOrder",
        "getOrderHistory",
        "getOrderNotes",
        "getAddresses",
        "getDownloads",
        "getFavoriteIds",
        "getWishlists",
        "getWishlistItems",
        "getRecentlyViewed",
        "getProductAlerts",
        "getActiveAlertsFor",
        "getShippingEstimate",
    ],
    "#/lib/account-data": "*",
    "#/lib/session": "*",
    "#/lib/page-models/account": "*",
    "#/lib/page-models/checkout": "*",
    "#/lib/page-models/cart": "*",
    "#/lib/page-models/deliver-to": "*",
    "#/lib/page-models/shipping-estimate": "*",
    "next/headers": ["cookies", "headers"],
    "next/server": ["connection"],
};

function isPersonal(source, imported) {
    const names = PERSONAL[source];
    if (!names) return false;
    return names === "*" || names.includes(imported);
}

/** Whether the module exports `instant = false` (a route that blocks on purpose). */
function blocksOnPurpose(program) {
    for (const statement of program.body ?? []) {
        if (statement.type !== "ExportNamedDeclaration" || statement.declaration?.type !== "VariableDeclaration") continue;
        for (const declarator of statement.declaration.declarations) {
            if (
                declarator.id.type === "Identifier" &&
                declarator.id.name === "instant" &&
                declarator.init?.type === "Literal" &&
                declarator.init.value === false
            )
                return true;
        }
    }
    return false;
}

/** Whether a `page.tsx` has a `loading.tsx` beside it (its segment's own `<Suspense>` boundary). */
function streamedBySegmentLoading(filename) {
    if (!filename || basename(filename) !== "page.tsx") return false;
    return existsSync(join(dirname(filename), "loading.tsx"));
}

/** The route-level functions whose own bodies render outside any hole. */
function isRouteFunction(node) {
    const parent = node.parent;
    if (parent?.type === "ExportDefaultDeclaration") return true;
    if (node.type === "FunctionDeclaration" && node.id?.name === "generateMetadata")
        return parent?.type === "ExportNamedDeclaration";
    return false;
}

export default {
    meta: {
        type: "problem",
        docs: {
            description:
                "Bazaar route components read personal data and search params only inside a live hole (`ShopperHole` / `LiveHole` / `<Suspense>`).",
        },
        messages: {
            personal:
                "`{{name}}()` reads the shopper's data in the route component itself: the page blocks and its navigation is not instant. Read it inside a hole (`ShopperHole` / `LiveHole` from `#/lib/live-hole`), or export `instant = false` with a reason if the route must block.",
            searchParams:
                "`await searchParams` in the route component blocks the page on runtime data. Pass the promise into a hole (`LiveHole` / `ShopperHole`) and await it there.",
        },
    },
    create(context) {
        let skip = false;
        const personal = new Map();
        /** One entry per enclosing function: whether it is a route-level function. */
        const stack = [];
        const enter = (node) => stack.push(isRouteFunction(node));
        const exit = () => stack.pop();
        const inRouteBody = () => stack.length > 0 && stack[stack.length - 1] === true;
        return {
            Program(node) {
                skip = blocksOnPurpose(node) || streamedBySegmentLoading(context.physicalFilename ?? context.filename);
            },
            ImportDeclaration(node) {
                if (node.importKind === "type") return;
                for (const spec of node.specifiers) {
                    if (spec.type !== "ImportSpecifier" || spec.importKind === "type") continue;
                    const imported = spec.imported.type === "Identifier" ? spec.imported.name : spec.imported.value;
                    if (isPersonal(node.source.value, imported)) personal.set(spec.local.name, imported);
                }
            },
            FunctionDeclaration: enter,
            "FunctionDeclaration:exit": exit,
            FunctionExpression: enter,
            "FunctionExpression:exit": exit,
            ArrowFunctionExpression: enter,
            "ArrowFunctionExpression:exit": exit,
            CallExpression(node) {
                if (skip || !inRouteBody()) return;
                if (node.callee.type === "Identifier" && personal.has(node.callee.name)) {
                    context.report({ node, messageId: "personal", data: { name: node.callee.name } });
                }
            },
            AwaitExpression(node) {
                if (skip || !inRouteBody()) return;
                const arg = node.argument;
                const named = (n) =>
                    (n?.type === "Identifier" && n.name === "searchParams") ||
                    (n?.type === "MemberExpression" &&
                        !n.computed &&
                        n.property.type === "Identifier" &&
                        n.property.name === "searchParams");
                const awaited =
                    named(arg) ||
                    (arg?.type === "CallExpression" &&
                        arg.callee.type === "MemberExpression" &&
                        arg.callee.object.type === "Identifier" &&
                        arg.callee.object.name === "Promise" &&
                        arg.arguments[0]?.type === "ArrayExpression" &&
                        arg.arguments[0].elements.some(named));
                if (awaited) context.report({ node, messageId: "searchParams" });
            },
        };
    },
};

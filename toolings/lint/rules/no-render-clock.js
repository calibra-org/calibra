/**
 * The bazaar's pages are prerendered shells, cached per shop and URL (docs/performance.md §8). A
 * server render that reads the clock or a random number outside a cache scope is an error under
 * Cache Components, and the build cannot see it: the build-time placeholder shop takes other
 * branches, so it surfaces as a 500 on every request to that URL in production. Read the time on the
 * client (`useNow()`), inside a `'use cache'` function (the value is then part of the entry), or in
 * an editor-only branch with a suppression that says so.
 *
 * Flags `Date.now()`, `new Date()` without arguments, and `Math.random()` in server modules (files
 * without a `"use client"` directive) unless an enclosing function opens a `'use cache'` scope.
 *
 * Also flags a dynamic `import()` there: under `next dev` a lazy chunk is compiled on its first
 * import, and the dev server's bookkeeping for that compile reads `Date.now()` in the importing
 * render's async context. In the static stage of a shell (e.g. after a server HMR update re-evaluates
 * every module) that is reported as the same blocking route, blamed on whichever component started
 * the import (the message catalogs the request config loaded showed up as the segment's
 * `loading.tsx`). Import statically, or import inside a `'use cache'` function.
 */

function isUseClientModule(program) {
    for (const statement of program.body ?? []) {
        if (statement.type !== "ExpressionStatement") break;
        const value = statement.directive ?? (statement.expression?.type === "Literal" ? statement.expression.value : undefined);
        if (typeof value !== "string") break;
        if (value === "use client") return true;
    }
    return false;
}

function opensCache(statements) {
    for (const statement of statements ?? []) {
        if (statement.type !== "ExpressionStatement") break;
        const value = statement.directive ?? (statement.expression?.type === "Literal" ? statement.expression.value : undefined);
        if (typeof value !== "string") break;
        if (value === "use cache" || value.startsWith("use cache:")) return true;
    }
    return false;
}

function isMember(node, object, property) {
    return (
        node?.type === "MemberExpression" &&
        !node.computed &&
        node.object.type === "Identifier" &&
        node.object.name === object &&
        node.property.type === "Identifier" &&
        node.property.name === property
    );
}

export default {
    meta: {
        type: "problem",
        docs: {
            description: "No clock or random reads in server render code outside a `'use cache'` scope (cached page shells).",
        },
        messages: {
            forbidden:
                "`{{name}}` in a server render breaks the cached page shell (a runtime 500 the build does not catch). Read it on the client (`useNow()`), inside `'use cache'`, or in an editor-only branch.",
            dynamicImport:
                "A dynamic `import()` in a server render compiles a lazy chunk mid-render under `next dev`, which reads the clock and blocks the cached page shell. Import statically, or inside a `'use cache'` function.",
        },
    },
    create(context) {
        let client = false;
        let moduleCached = false;
        const stack = [];
        const enter = (node) => {
            const body = node.body?.type === "BlockStatement" ? node.body.body : null;
            stack.push(opensCache(body));
        };
        const exit = () => {
            stack.pop();
        };
        const allowed = () => client || moduleCached || stack.includes(true);
        return {
            Program(node) {
                client = isUseClientModule(node);
                moduleCached = opensCache(node.body);
            },
            FunctionDeclaration: enter,
            "FunctionDeclaration:exit": exit,
            FunctionExpression: enter,
            "FunctionExpression:exit": exit,
            ArrowFunctionExpression: enter,
            "ArrowFunctionExpression:exit": exit,
            CallExpression(node) {
                if (allowed()) return;
                if (isMember(node.callee, "Date", "now"))
                    context.report({ node, messageId: "forbidden", data: { name: "Date.now()" } });
                else if (isMember(node.callee, "Math", "random"))
                    context.report({ node, messageId: "forbidden", data: { name: "Math.random()" } });
            },
            ImportExpression(node) {
                if (allowed()) return;
                context.report({ node, messageId: "dynamicImport" });
            },
            NewExpression(node) {
                if (allowed()) return;
                if (node.callee.type === "Identifier" && node.callee.name === "Date" && node.arguments.length === 0) {
                    context.report({ node, messageId: "forbidden", data: { name: "new Date()" } });
                }
            },
        };
    },
};

/**
 * `@calibra/composer` (validator, commands, manifests, zod) never reaches a shopper. It runs in
 * server components (the rendering runtime) and in the lazy editor. A `"use client"` module outside
 * `apps/web/src/composer/editor/**` (excluded through `.oxlintrc.json`) must not import it, because
 * that module ships to every shopper who renders it. Type-only imports are erased and stay allowed.
 */
function isClientModule(program) {
    for (const statement of program.body) {
        if (statement.type !== "ExpressionStatement" || typeof statement.directive !== "string") break;
        if (statement.directive === "use client") return true;
    }
    return false;
}

export default {
    meta: {
        type: "problem",
        docs: { description: "Client modules outside the lazy editor must not import `@calibra/composer`." },
        messages: {
            forbidden:
                '`{{source}}` in a "use client" module would ship the Composer package to shoppers. Use it in a server component, or inside `src/composer/editor/**` (lazy).',
        },
    },
    create(context) {
        let client = false;
        const check = (node) => {
            const source = node.source?.value;
            if (!client || typeof source !== "string") return;
            if (source !== "@calibra/composer" && !source.startsWith("@calibra/composer/")) return;
            if (node.importKind === "type" || node.exportKind === "type") return;
            context.report({ node, messageId: "forbidden", data: { source } });
        };
        return {
            Program(node) {
                client = isClientModule(node);
            },
            ImportDeclaration: check,
            ExportNamedDeclaration: check,
            ExportAllDeclaration: check,
        };
    },
};

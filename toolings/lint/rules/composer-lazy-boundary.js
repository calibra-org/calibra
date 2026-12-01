/**
 * The Composer editor is lazy: shoppers download zero editor bytes. Outside the editor's own folder
 * (`apps/web/src/composer/editor/**`, excluded through `.oxlintrc.json`), nothing may statically
 * import editor code, dnd-kit or tiptap (the in-place rich-text writer). The two mounts (`#/composer/editor/mounts/*`) are the only entry:
 * they hold nothing but `next/dynamic(() => import(…))`. A dynamic `import()` and a type-only import
 * are fine (neither ships editor code into the importing chunk).
 */
const EDITOR = /(^#\/composer\/editor\/|\/composer\/editor\/|^\.{1,2}\/editor\/)/;
const MOUNTS = /\/composer\/editor\/mounts\//;

function forbidden(source) {
    if (source.startsWith("@dnd-kit/") || source.startsWith("@tiptap/")) return true;
    /** The editor's stylesheet (imported by the `/__editor` root layout) is CSS, never shopper JS. */
    if (source.endsWith(".css")) return false;
    if (!EDITOR.test(source)) return false;
    return !MOUNTS.test(source) && !/^\.{1,2}\/editor\/mounts\//.test(source);
}

export default {
    meta: {
        type: "problem",
        docs: { description: "Editor code, dnd-kit and tiptap load only through the editor mounts' dynamic import." },
        messages: {
            forbidden:
                "`{{source}}` is editor code: import it only inside `src/composer/editor/**`, or render the lazy mount (`#/composer/editor/mounts/*`). Shoppers must download zero editor bytes.",
        },
    },
    create(context) {
        const check = (node) => {
            const source = node.source?.value;
            if (typeof source !== "string" || !forbidden(source)) return;
            if (node.importKind === "type" || node.exportKind === "type") return;
            context.report({ node, messageId: "forbidden", data: { source } });
        };
        return { ImportDeclaration: check, ExportNamedDeclaration: check, ExportAllDeclaration: check };
    },
};

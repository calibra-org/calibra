/**
 * The panels' heavy libraries load lazily (docs/performance-round-2.md §7.2): `recharts` (about
 * 135 KB gzip) and the tiptap / ProseMirror editor (`@tiptap/*`, about 160 KB) and pdf.js (`pdfjs-dist`, about 150 KB plus its worker) are imported only by
 * the modules designated as lazy, which the rest of the app reaches through `next/dynamic` or
 * `import()`. Those modules are switched off for this rule in `.oxlintrc.json`; anywhere else a static
 * import puts the library in a route's first load. A type-only import and a dynamic `import()` are
 * fine (neither ships the library into the importing chunk). The bundle budgets'
 * `forbiddenInFirstLoad` markers (`scripts/perf/budgets/*.json`) check the built result.
 */
function heavy(source) {
    if (source === "recharts" || source.startsWith("recharts/")) return "recharts";
    if (source.startsWith("@tiptap/")) return "tiptap";
    if (source === "pdfjs-dist" || source.startsWith("pdfjs-dist/")) return "pdf.js";
    return null;
}

export default {
    meta: {
        type: "problem",
        docs: { description: "recharts, tiptap and pdf.js are imported only by the panels' designated lazy modules." },
        messages: {
            forbidden:
                "`{{source}}` ({{library}}) is heavy: import it only in a module loaded through `next/dynamic` / `import()`, and list that module as lazy in `.oxlintrc.json`, so it stays out of the route's first load.",
        },
    },
    create(context) {
        const check = (node) => {
            const source = node.source?.value;
            if (typeof source !== "string") return;
            const library = heavy(source);
            if (!library) return;
            if (node.importKind === "type" || node.exportKind === "type") return;
            context.report({ node, messageId: "forbidden", data: { source, library } });
        };
        return { ImportDeclaration: check, ExportNamedDeclaration: check, ExportAllDeclaration: check };
    },
};

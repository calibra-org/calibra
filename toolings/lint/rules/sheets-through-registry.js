/**
 * A record or sub-task sheet is a URL sheet: declared with `defineSheet` in the app's sheets module
 * (`#/lib/sheets`), opened by writing the `?sheets=` stack, so Back closes it, Forward reopens it,
 * a reload or a shared link restores it, and it stacks over other sheets. A sheet root rendered
 * straight from component state (`<SheetRoot open={editing !== null}>`, `<Sheet open={open}>`) has
 * none of that and silently loses the operator's place on every navigation.
 *
 * Two shapes are reported in app code:
 *
 * - **`localSheet`**: JSX for a raw sheet root (`Sheet`, `SheetRoot` or `SheetContent` imported from
 *   `#/components/ui/sheet`, `@raayti/panel-kit/sheet` or `@raayti/panel-kit`). Sheet content
 *   renders `SheetFrame` (or the header / body / footer parts) inside its layer instead; the root is
 *   `StackedSheet`, which only the sheets module renders.
 * - **`directSystem`**: an import of `@raayti/panel-kit/sheets`. The generic system is bound to each
 *   app's URL adapter and id union in `#/lib/sheets`; importing it elsewhere skips both.
 *
 * Overlays that are not a record or a sub-task (the mobile nav drawer, a picker's bottom sheet) stay
 * local and say why: `// oxlint-disable-next-line raayti/sheets-through-registry -- <reason>`.
 * Scoped in `.oxlintrc.json` to the panels, off in the sheets modules and the primitive's re-export.
 */

const SHEET_SOURCES = new Set(["#/components/ui/sheet", "@raayti/panel-kit/sheet", "@raayti/panel-kit"]);
const ROOTS = new Set(["Sheet", "SheetRoot", "SheetContent"]);
const SYSTEM_SOURCE = "@raayti/panel-kit/sheets";

/** The name a JSX opening element refers to (`<Sheet>` → `Sheet`, `<ui.Sheet>` → `ui.Sheet`). */
function elementName(name) {
    if (name.type === "JSXIdentifier") return name.name;
    if (name.type === "JSXMemberExpression") return `${elementName(name.object)}.${name.property.name}`;
    return null;
}

export default {
    meta: {
        type: "problem",
        docs: { description: "Record and sub-task sheets are URL sheets declared with `defineSheet`, not local sheet roots." },
        messages: {
            localSheet:
                "`<{{name}}>` opens a sheet from local state, so Back, a reload and a shared link lose it. Declare it with `defineSheet` in `#/lib/sheets` (open it with the definition's `useOpen()` / `useSheet().open`, render `SheetFrame` inside). A non-record overlay (nav drawer, picker) disables this rule with a reason.",
            directSystem:
                "Import sheets from the app's `#/lib/sheets`, not `@raayti/panel-kit/sheets`: the app module binds the system to its `?sheets=` adapter and its sheet ids.",
        },
    },
    create(context) {
        /** Local names bound to a raw sheet root in this file. */
        const roots = new Set();
        /** Local names bound to a whole sheet module namespace (`import * as ui from …`). */
        const namespaces = new Set();
        return {
            ImportDeclaration(node) {
                const source = node.source.value;
                if (source === SYSTEM_SOURCE) {
                    context.report({ node, messageId: "directSystem" });
                    return;
                }
                if (!SHEET_SOURCES.has(source) || node.importKind === "type") return;
                for (const specifier of node.specifiers) {
                    if (specifier.type === "ImportNamespaceSpecifier") namespaces.add(specifier.local.name);
                    if (specifier.type !== "ImportSpecifier" || specifier.importKind === "type") continue;
                    const imported =
                        specifier.imported.type === "Identifier" ? specifier.imported.name : specifier.imported.value;
                    if (ROOTS.has(imported)) roots.add(specifier.local.name);
                }
            },
            JSXOpeningElement(node) {
                const name = elementName(node.name);
                if (name === null) return;
                const [head, tail] = name.split(".");
                const isRoot = tail === undefined ? roots.has(head) : namespaces.has(head) && ROOTS.has(tail);
                if (isRoot) context.report({ node, messageId: "localSheet", data: { name } });
            },
        };
    },
};

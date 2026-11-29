/**
 * Loading indicators are the `<Spinner>` component, never a raw loader icon. A bare `Loader2`
 * ignores the Spinner's `size` scale (lucide reads `size="sm"` as an unknown pixel value and falls
 * back to 24px), does not spin unless every call site remembers `animate-spin`, and skips the
 * reduced-motion and `aria-hidden` handling the component owns — it renders as a big static glyph.
 *
 * Flags `Loader` / `Loader2` / `LoaderCircle` (and lucide's `…Icon` / `Lucide…` aliases) pulled
 * from any icon source: `lucide-react`, the `#/icons` proxy, `@calibra/panel-kit/icons`, or a
 * relative `…/icons` module inside panel-kit. Covers named imports, re-exports, namespace member
 * access (`Icons.Loader2`), and deep `lucide-react/…/icons/loader-2` paths. The Spinner component
 * itself and the icon registry are exempted through `.oxlintrc.json` overrides, not a path check.
 */

/** `Loader`, `Loader2`, `LoaderCircle`, plus lucide's `LoaderIcon` / `LucideLoader2` aliases. */
const BANNED_NAME = /^(?:Lucide)?Loader(?:2|Circle)?(?:Icon)?$/;

/** A deep per-icon lucide path: `lucide-react/dist/esm/icons/loader-2(.js)`. */
const BANNED_DEEP_PATH = /\/icons\/loader(?:-2|-circle)?(?:\.js)?$/;

/** Module specifiers that resolve to an icon set. */
function isIconSource(source) {
    if (source === "lucide-react" || source.startsWith("lucide-react/")) return true;
    if (source === "#/icons" || source.startsWith("#/icons/")) return true;
    if (source === "@calibra/panel-kit/icons" || source.startsWith("@calibra/panel-kit/icons/")) return true;
    return source.startsWith(".") && /(?:^|\/)icons(?:\/[^/]+)?$/.test(source);
}

/** The exported name a specifier refers to, whether written as an identifier or a string literal. */
function specifierName(node) {
    if (node === undefined || node === null) return null;
    if (node.type === "Identifier") return node.name;
    return typeof node.value === "string" ? node.value : null;
}

export default {
    meta: {
        type: "problem",
        docs: { description: "Render loading states with the `<Spinner>` component, never a raw loader icon." },
        messages: {
            raw: 'Use `<Spinner>` (`#/components/ui/spinner`, or `../spinner` inside panel-kit) instead of the raw `{{name}}` icon. Size it with `size="xs|sm|md|lg|xl"`; it already spins and is `aria-hidden`.',
        },
    },
    create(context) {
        /** Local names bound by `import * as X from "<icon source>"`. */
        const namespaces = new Set();

        const report = (node, name) => context.report({ node, messageId: "raw", data: { name } });

        const checkSpecifiers = (node, pick) => {
            for (const spec of node.specifiers ?? []) {
                if (spec.type === "ImportNamespaceSpecifier") {
                    namespaces.add(spec.local.name);
                    continue;
                }
                const name = specifierName(pick(spec));
                if (name !== null && BANNED_NAME.test(name)) report(spec, name);
            }
        };

        const checkMember = (object, property, node) => {
            if (object?.type !== "Identifier" && object?.type !== "JSXIdentifier") return;
            if (!namespaces.has(object.name)) return;
            const name = property?.name;
            if (typeof name === "string" && BANNED_NAME.test(name)) report(node, name);
        };

        return {
            ImportDeclaration(node) {
                const source = node.source.value;
                if (typeof source !== "string" || !isIconSource(source)) return;
                if (BANNED_DEEP_PATH.test(source)) {
                    report(node, source.split("/").pop().replace(/\.js$/, ""));
                    return;
                }
                checkSpecifiers(node, (spec) => (spec.type === "ImportSpecifier" ? spec.imported : null));
            },
            ExportNamedDeclaration(node) {
                const source = node.source?.value;
                if (typeof source !== "string" || !isIconSource(source)) return;
                checkSpecifiers(node, (spec) => spec.local);
            },
            MemberExpression(node) {
                if (!node.computed) checkMember(node.object, node.property, node);
            },
            JSXMemberExpression(node) {
                checkMember(node.object, node.property, node);
            },
        };
    },
};

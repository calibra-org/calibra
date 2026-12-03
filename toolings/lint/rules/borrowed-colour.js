/**
 * A semantic colour token used for a meaning it does not have (spec `apps/admin/docs/design-system.md`
 * §2.10). Only the misuses that read mechanically from the code are checked:
 *
 * - `dragDrop`: a class applied while something is dragged or hovered for a drop (`dragOver && …`,
 *   `isDragging ? … : …`, `drop.over && …`) paints with the primary, selection, focus or link
 *   colour. Drag and drop has its own roles: `drop-target` (the zone), `drag-indicator` (the line,
 *   edge or chip).
 * - `unread`: an unread state (`unread && …`) borrows selection, primary or a status tone. Use
 *   `unread` / `unread-dot`.
 * - `edgeShadow`: a gradient through the modal scrim (`from-overlay`) or one that starts from a border
 *   token (`from-border`; a hairline that fades in and out, `via-border-strong`, is still a border). A shade at a scrolled edge is `scroll-shadow`; a veil over a photo is `scrim`.
 * - `borderAsText`: a border token painting text (`text-danger-border`, `text-border`). An edge is
 *   not a text colour; on the inverted bulk bar destructive text is `inverse-danger`.
 * - `solidForeground`: `text-{tone}-foreground` on the pale `bg-{tone}-subtle`. The foreground is
 *   the text on the solid fill; on the pale fill the text is the bare tone (`text-{tone}`).
 * - `requiredMarker`: a required-field `*` coloured with anything but `text-required` (the danger
 *   red happens to match it today; "required" is not an error).
 */

const TONES = "(?:success|warning|danger|info)";
const SURFACE_UTILITY = "(?:bg|text|border(?:-[xytbse])?|ring|outline|fill|stroke|decoration|shadow)";

/** Drag-and-drop and unread conditions, read from the condition's source text. */
const DRAG_CONDITION = /drag|drop|\bover\b|isOver/i;
const UNREAD_CONDITION = /unread/i;

const DRAG_BORROWED = new RegExp(`^!?${SURFACE_UTILITY}-(?:primary|selected|ring|link)(?:-[a-z-]+)?(?:/\\S+)?!?$`);
const UNREAD_BORROWED = new RegExp(`^!?${SURFACE_UTILITY}-(?:primary|selected|link|${TONES})(?:-[a-z-]+)?(?:/\\S+)?!?$`);
/** A gradient through the scrim, or one that starts from a border token (a fading hairline `via-border` stays fine). */
const EDGE_GRADIENT = /^!?(?:(?:from|via|to)-overlay|from-border(?:-subtle|-strong)?)(?:\/\S+)?!?$/;
const BORDER_AS_TEXT = new RegExp(`^!?text-(?:${TONES}-border|border(?:-subtle|-strong)?|selected-border)!?$`);
const MARKER_COLOUR =
    /^!?text-(?!required\b)(?!(?:xs|sm|base|lg|xl|\d)\b)(?!(?:micro|meta|ui|body|heading|page|kpi)\b)(?!(?:start|end|center|left|right|justify)\b)[a-z][\w-]*$/;

/** Split a class string into `[variants, utility]` pairs, brackets respected. */
function utilities(text) {
    const out = [];
    for (const token of text.split(/\s+/).filter(Boolean)) {
        let depth = 0;
        let start = 0;
        for (let index = 0; index < token.length; index += 1) {
            const char = token[index];
            if (char === "[") depth += 1;
            else if (char === "]") depth -= 1;
            else if (char === ":" && depth === 0) start = index + 1;
        }
        out.push({ variants: token.slice(0, start), utility: token.slice(start), token });
    }
    return out;
}

/** Every static string inside a node (literals, template quasis, nested `cn(…)` arguments). */
function strings(node, out = []) {
    if (!node || typeof node !== "object") return out;
    if (node.type === "Literal" && typeof node.value === "string") out.push({ text: node.value, node });
    else if (node.type === "TemplateLiteral")
        for (const quasi of node.quasis) out.push({ text: quasi.value.cooked ?? "", node: quasi });
    for (const key of Object.keys(node)) {
        if (key === "parent" || key === "loc" || key === "range") continue;
        const value = node[key];
        if (Array.isArray(value)) for (const child of value) strings(child, out);
        else if (value && typeof value === "object" && typeof value.type === "string") strings(value, out);
    }
    return out;
}

function elementName(name) {
    if (name.type === "JSXIdentifier") return name.name;
    if (name.type === "JSXMemberExpression") return name.property.name;
    return "";
}

export default {
    meta: {
        type: "problem",
        docs: {
            description:
                "Semantic colour tokens keep their meaning: no borrowed roles for drag and drop, unread, edges, markers.",
        },
        messages: {
            dragDrop:
                "`{{utility}}` paints a drag-and-drop state with a borrowed role. Use `drop-target` (the zone or row that takes the drop) or `drag-indicator` (the line, edge or chip of the lifted item and where it lands).",
            unread: "`{{utility}}` paints an unread state with a borrowed role. Use `bg-unread` (the row) and `bg-unread-dot` (its dot).",
            edgeShadow:
                "`{{utility}}` builds a shade from the {{source}} token. A shade at a scrolled edge is `from-scroll-shadow`; a veil over a photo is `from-scrim` / `from-scrim-strong`.",
            borderAsText:
                "`{{utility}}` paints text with a border token. Use a text role (`text-{tone}`, `text-faint`, …; destructive text on the inverted bulk bar is `text-inverse-danger`).",
            solidForeground:
                "`{{utility}}` is the text on the solid `bg-{{tone}}-solid`, not on the pale `bg-{{tone}}-subtle`. Use `text-{{tone}}` there.",
            requiredMarker: "The required marker `*` wears `{{utility}}`. Use `text-required` (or `<Label required>`).",
        },
        schema: [],
    },
    create(context) {
        const source = context.sourceCode ?? context.getSourceCode();

        /** Report the first utility in `branch`'s strings that `pattern` matches (focus variants excepted). */
        function checkBranch(branch, pattern, messageId) {
            for (const { text, node } of strings(branch)) {
                for (const { variants, utility, token } of utilities(text)) {
                    if (/focus/.test(variants)) continue;
                    if (pattern.test(utility)) {
                        context.report({ node, messageId, data: { utility: token } });
                        return;
                    }
                }
            }
        }

        function checkConditional(test, branch) {
            const condition = source.getText(test);
            if (UNREAD_CONDITION.test(condition)) checkBranch(branch, UNREAD_BORROWED, "unread");
            else if (DRAG_CONDITION.test(condition)) checkBranch(branch, DRAG_BORROWED, "dragDrop");
        }

        function checkString(text, node) {
            const parsed = utilities(text);
            for (const { utility, token } of parsed) {
                if (EDGE_GRADIENT.test(utility)) {
                    const from = utility.replace(/^!?(?:from|via|to)-/, "").split("/")[0];
                    context.report({ node, messageId: "edgeShadow", data: { utility: token, source: from } });
                } else if (BORDER_AS_TEXT.test(utility)) {
                    context.report({ node, messageId: "borderAsText", data: { utility: token } });
                }
            }
            const bare = parsed.filter((entry) => entry.variants === "").map((entry) => entry.utility);
            for (const utility of bare) {
                const match = new RegExp(`^text-(${TONES})-foreground$`).exec(utility);
                if (match && bare.includes(`bg-${match[1]}-subtle`)) {
                    context.report({ node, messageId: "solidForeground", data: { utility, tone: match[1] } });
                }
            }
        }

        return {
            LogicalExpression(node) {
                if (node.operator === "&&") checkConditional(node.left, node.right);
            },
            ConditionalExpression(node) {
                checkConditional(node.test, node.consequent);
            },
            Literal(node) {
                if (typeof node.value === "string") checkString(node.value, node);
            },
            TemplateElement(node) {
                checkString(node.value.cooked ?? node.value.raw, node);
            },
            JSXElement(node) {
                const children = node.children.filter((child) => !(child.type === "JSXText" && child.value.trim() === ""));
                if (children.length !== 1 || children[0].type !== "JSXText" || children[0].value.trim() !== "*") return;
                const attribute = node.openingElement.attributes.find(
                    (a) => a.type === "JSXAttribute" && a.name.name === "className",
                );
                if (!attribute || elementName(node.openingElement.name) === "") return;
                for (const { text } of strings(attribute.value)) {
                    for (const { variants, utility, token } of utilities(text)) {
                        if (variants === "" && MARKER_COLOUR.test(utility)) {
                            context.report({ node: attribute, messageId: "requiredMarker", data: { utility: token } });
                            return;
                        }
                    }
                }
            },
        };
    },
};

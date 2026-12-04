import { classScanner } from "../lib/match.js";

/** Letter-spacing utilities (`tracking-tight`, `tracking-[0.02em]`) and their arbitrary-property form. */
const TRACKING = /^(?:tracking-(?!normal$).+|\[letter-spacing:.+\])$/;

/** Latin-only typography that breaks Persian: case transforms and justification. */
const LATIN_ONLY = /^(?:uppercase|lowercase|capitalize|text-justify)$/;

/** Literal `letterSpacing` values that leave the text at its natural spacing. */
const ZERO_SPACING = /^(?:0(?:\.0+)?(?:px|em|rem)?|normal)$/;

/** The key of an object property (`letterSpacing`, `"letterSpacing"`), or `null` when computed. */
function propertyName(property) {
    if (property.computed) return null;
    if (property.key.type === "Identifier") return property.key.name;
    if (property.key.type === "Literal" && typeof property.key.value === "string") return property.key.value;
    return null;
}

/** Whether a `letterSpacing` value is a literal zero / `normal` (anything else, a variable included, is not). */
function isZeroSpacing(value) {
    if (value.type === "Literal")
        return value.value === 0 || (typeof value.value === "string" && ZERO_SPACING.test(value.value.trim()));
    if (value.type === "TemplateLiteral" && value.expressions.length === 0)
        return ZERO_SPACING.test(value.quasis[0].value.cooked.trim());
    return false;
}

/**
 * Persian never takes letter-spacing. Arabic script is joined: tracking pulls the letters of a word
 * apart and breaks the connections a reader recognises words by, and it has no case to transform
 * and justifies with kashida, not inter-letter gaps. So in the marketing site no class string may
 * carry `tracking-*` (except `tracking-normal`, which resets it), `uppercase` / `lowercase` /
 * `capitalize` or `text-justify`, and no style object may set a non-zero `letterSpacing`. Linear's
 * display headings track tight; ours never do (PLAN §3.4).
 */
export default {
    meta: {
        type: "problem",
        docs: { description: "No letter-spacing, case transforms or justification on Persian text." },
        messages: {
            tracking:
                "`{{token}}` sets letter-spacing; Persian is joined script and never takes tracking. Remove it (tighten with size or weight instead).",
            latinOnly: "`{{token}}` is Latin-only typography (case / justification) and breaks Persian. Remove it.",
            style: "`letterSpacing` must be 0 or `normal` on Persian text; tracking breaks the joins between letters.",
        },
    },
    create(context) {
        return {
            ...classScanner((utility, token, node) => {
                if (TRACKING.test(utility)) context.report({ node, messageId: "tracking", data: { token } });
                else if (LATIN_ONLY.test(utility)) context.report({ node, messageId: "latinOnly", data: { token } });
            }),
            Property(node) {
                if (propertyName(node) !== "letterSpacing") return;
                if (!isZeroSpacing(node.value)) context.report({ node, messageId: "style" });
            },
        };
    },
};

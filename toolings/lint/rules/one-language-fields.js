/**
 * The admin edits shop content in ONE language at a time (`apps/admin/docs/localized-content.md`).
 * A form that puts «عنوان (فارسی)» next to «عنوان (انگلیسی)» does not scale (a shop with 30
 * languages would show 30 fields) and, worse, its save tends to send the second language back
 * empty, wiping a stored translation.
 *
 * Flags the three shapes a side-by-side language field takes in code:
 *
 * - a text field pinned to a language with a literal `lang` (`<Input lang="en" …>`,
 *   `<Textarea lang="fa" …>`): bind it to the editing language with `LocalizedInput` /
 *   `LocalizedTextarea` or spread `useLocalizedControlProps()` instead;
 * - a react-hook-form field registered under a language-suffixed name (`register("titleEn")`);
 * - a label read from a language-suffixed message key (`t("titleFa")`, `t("fields.descriptionEn")`).
 *
 * Only content-field stems are matched (title, name, description, slug, seo…, note, label, …), so
 * an unrelated language option such as the export's `t("headerEn")` never fires.
 */

const CONTENT_KEY =
    /(^|\.)(title|name|description|summary|slug|label|seo[A-Za-z]*|note|body|text|subtitle|caption|alt|excerpt|content)(Fa|En)$/;
/** A language infix before a content field: `seoFaTitle`, `metaEnDescription`. */
const CONTENT_KEY_INFIX = /(^|\.)[a-z][A-Za-z]*(Fa|En)(Title|Description|Name|Slug|Label)$/;
const TRANSLATE_CALLEE = /^t([A-Z]\w*)?$/;

/** The element's name as written: `input`, `Input`, `Form.Input`. */
function elementName(name) {
    if (name.type === "JSXIdentifier") return name.name;
    if (name.type === "JSXMemberExpression") return `${elementName(name.object)}.${name.property.name}`;
    return "";
}

/** Whether the element is a text field: the host `input` / `textarea` or a `…Input` / `…Textarea` component. */
function isTextField(node) {
    const name = elementName(node.name);
    if (name === "input" || name === "textarea") return true;
    const last = name.split(".").pop() ?? "";
    return /^[A-Z]/.test(last) && (last.endsWith("Input") || last.endsWith("Textarea"));
}

/** The static string an attribute value holds, or `null` when it is dynamic. */
function staticValue(value) {
    if (!value) return null;
    if (value.type === "Literal" && typeof value.value === "string") return value.value;
    if (value.type !== "JSXExpressionContainer") return null;
    const expression = value.expression;
    if (expression.type === "Literal" && typeof expression.value === "string") return expression.value;
    if (expression.type === "TemplateLiteral" && expression.expressions.length === 0)
        return expression.quasis[0]?.value.cooked ?? null;
    return null;
}

/** The called function's own name: `register` for `register(…)` and `form.register(…)`. */
function calleeName(callee) {
    if (callee.type === "Identifier") return callee.name;
    if (callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier")
        return callee.property.name;
    return "";
}

export default {
    meta: {
        type: "problem",
        docs: { description: "Admin forms edit one language at a time: no side-by-side per-language fields." },
        messages: {
            pinnedLang:
                'A text field pinned to `lang="{{lang}}"` is a side-by-side language field. Edit the editing language with `LocalizedInput` / `LocalizedTextarea` or `useLocalizedControlProps()` (`#/components/localized`).',
            suffixedField:
                '`{{key}}` names one language of a field. Keep every language in one `{ fa, en, … }` value and register `localizedName("…", editingLocale)` (`#/components/localized`).',
            suffixedLabel:
                "`{{key}}` labels one language of a field. Label the field once, without the language («عنوان», not «عنوان (فارسی)»); the editing language is implied (`docs/localized-content.md`).",
        },
        schema: [],
    },
    create(context) {
        return {
            JSXOpeningElement(node) {
                if (!isTextField(node)) return;
                const attribute = node.attributes.find((a) => a.type === "JSXAttribute" && a.name.name === "lang");
                if (!attribute) return;
                const lang = staticValue(attribute.value);
                if (lang === null) return;
                context.report({ node: attribute, messageId: "pinnedLang", data: { lang } });
            },
            CallExpression(node) {
                const first = node.arguments[0];
                if (!first || first.type !== "Literal" || typeof first.value !== "string") return;
                if (!CONTENT_KEY.test(first.value) && !CONTENT_KEY_INFIX.test(first.value)) return;
                const name = calleeName(node.callee);
                if (name === "register") {
                    context.report({ node: first, messageId: "suffixedField", data: { key: first.value } });
                } else if (node.callee.type === "Identifier" && TRANSLATE_CALLEE.test(name)) {
                    context.report({ node: first, messageId: "suffixedLabel", data: { key: first.value } });
                }
            },
        };
    },
};

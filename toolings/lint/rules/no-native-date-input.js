/**
 * Date and time entry goes through the shared dialog pickers, never a native
 * `<input type="date" | "datetime-local" | "time" | "month" | "week">`. The browser's own control
 * ignores the app's locale: a Persian shop gets a Gregorian `mm/dd/yyyy` mask with AM/PM, picked in
 * the laptop's time zone instead of the shop's, styled like nothing else in the product. It looks
 * fine to whoever wrote it in English on a Gregorian machine — the failure only shows for the
 * people the product is for.
 *
 * Flags a host `<input>` or any `…Input` component (`Input`, `AdornedInput`, …) whose `type` is one
 * of those values, written as a string literal, a literal in an expression container, or a template
 * literal without expressions. A dynamic `type={kind}` is not flagged (nothing to read statically).
 *
 * Use instead: operator panels — `DatePicker` / `DateTimePicker` / `TimePicker` from
 * `@calibra/panel-kit/date-picker` (the admin's `IsoDateField` for coupon-style days); the Composer
 * editor — `fields/date-time/date-time-field.tsx`. All sit on `@calibra/shared/date-time`.
 * A justified exception carries `// oxlint-disable-next-line calibra/no-native-date-input -- <reason>`.
 */

const NATIVE_TYPES = new Set(["date", "datetime-local", "time", "month", "week"]);

/** The element's name as written: `input`, `Input`, `Form.Input`. */
function elementName(name) {
    if (name.type === "JSXIdentifier") return name.name;
    if (name.type === "JSXMemberExpression") return `${elementName(name.object)}.${name.property.name}`;
    return "";
}

/** Whether the element is a text input: the host `input` or a capitalised `…Input` component. */
function isInputElement(node) {
    const name = elementName(node.name);
    if (name === "input") return true;
    const last = name.split(".").pop();
    return /^[A-Z]/.test(last) && last.endsWith("Input");
}

/** The static string a `type` attribute value holds, or `null` when it is dynamic. */
function staticValue(value) {
    if (!value) return null;
    if (value.type === "Literal" && typeof value.value === "string") return value.value;
    if (value.type !== "JSXExpressionContainer") return null;
    const expression = value.expression;
    if (expression.type === "Literal" && typeof expression.value === "string") return expression.value;
    if (expression.type === "TemplateLiteral" && expression.expressions.length === 0) {
        return expression.quasis[0]?.value.cooked ?? null;
    }
    return null;
}

export default {
    meta: {
        type: "problem",
        docs: { description: "Use the shared dialog date / time pickers instead of a native date or time input." },
        messages: {
            native: "Native `type=\"{{type}}\"` shows the browser's Gregorian / AM-PM control in the laptop's zone. Use `DatePicker` / `DateTimePicker` / `TimePicker` (`@calibra/panel-kit/date-picker`) in the panels, or the Composer's `DateTimeField` in the editor.",
        },
        schema: [],
    },
    create(context) {
        return {
            JSXOpeningElement(node) {
                if (!isInputElement(node)) return;
                const attribute = node.attributes.find((a) => a.type === "JSXAttribute" && a.name.name === "type");
                if (!attribute) return;
                const type = staticValue(attribute.value);
                if (type === null || !NATIVE_TYPES.has(type.trim().toLowerCase())) return;
                context.report({ node: attribute, messageId: "native", data: { type } });
            },
        };
    },
};

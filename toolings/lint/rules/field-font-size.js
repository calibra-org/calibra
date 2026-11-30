/**
 * A text field's font size never drops below 16px on a touch screen. iOS Safari zooms the whole page
 * into any focused input, textarea or select whose text is smaller, and leaves it zoomed after the
 * keyboard closes — the classic "this shop is a website" tell. The fix is never `maximum-scale=1`
 * (that takes pinch zoom away from people who need it); it is a 16px field.
 *
 * Flags a size utility under 16px (`text-caption`, `text-body-sm`, `text-body`, `text-xs`,
 * `text-sm`, an arbitrary `text-[13px]` / `text-[0.875rem]`) in the `className` / `inputClassName` of
 * a form control (for a wrapper with `inputClassName`, like `AdornedInput`, only that prop): a host `<input>` (except checkbox, radio, range, file, … that show no text),
 * `<textarea>` or `<select>`, or a component named `…Input` / `…Textarea` / `…Select` (the bazaar's
 * `Input`, `AdornedInput`, `Textarea`, `NativeSelect`, Base UI's `OTPField.Input`). Strings are read
 * wherever they sit in the expression (`cn()` arguments, conditionals, template literals).
 *
 * Use `text-field` (16px under a finger, 14px under a mouse) or scope a denser size to a precise
 * pointer with the `pointer-fine:` variant. Other variants (`md:`, `lg:`) don't help: a tablet is
 * wide and still touch.
 */

/** Size utilities below 16px in the bazaar scale and Tailwind's default scale. */
const SMALL_SIZES = new Set(["text-caption", "text-body-sm", "text-body", "text-xs", "text-sm"]);

/** Input types that render no editable text (no keyboard, no zoom). */
const TEXTLESS_TYPES = new Set(["checkbox", "radio", "range", "hidden", "file", "color", "submit", "button", "reset", "image"]);

/** Attributes that style the text-bearing element. */
const CLASS_ATTRIBUTES = new Set(["className", "inputClassName"]);

/** Whether a class token (variants stripped) sets a font size under 16px. */
function smallSize(base) {
    const utility = base.replace(/^!/, "");
    if (SMALL_SIZES.has(utility)) return true;
    const arbitrary = /^text-\[(\d*\.?\d+)(px|rem|em)\]$/.exec(utility);
    if (!arbitrary) return false;
    const value = Number(arbitrary[1]);
    return arbitrary[2] === "px" ? value < 16 : value < 1;
}

/** The offending tokens of a class string: small sizes not scoped to `pointer-fine:`. */
export function smallFieldSizes(text) {
    return text
        .split(/\s+/)
        .filter(Boolean)
        .filter((token) => {
            const parts = token.split(":");
            const base = parts.pop();
            return smallSize(base) && !parts.includes("pointer-fine");
        });
}

/** The element's name as written: `input`, `Input`, `OTPField.Input`. */
function elementName(name) {
    if (name.type === "JSXIdentifier") return name.name;
    if (name.type === "JSXMemberExpression") return `${elementName(name.object)}.${name.property.name}`;
    return "";
}

/** Whether a JSX element is a text-bearing form control. */
function isFieldElement(node) {
    const name = elementName(node.name);
    if (name === "textarea" || name === "select") return true;
    if (name === "input") {
        const type = node.attributes.find((a) => a.type === "JSXAttribute" && a.name.name === "type");
        const value = type?.value?.type === "Literal" ? type.value.value : null;
        return !(typeof value === "string" && TEXTLESS_TYPES.has(value));
    }
    const last = name.split(".").pop();
    return /(?:Input|Textarea|TextArea|Select)$/.test(last) && /^[A-Z]/.test(last);
}

/** Every string an expression can render, wherever it is nested. */
function collectStrings(node, out) {
    if (!node || typeof node !== "object") return out;
    if (node.type === "Literal" && typeof node.value === "string") {
        out.push({ text: node.value, node });
        return out;
    }
    if (node.type === "TemplateElement") {
        out.push({ text: node.value.cooked ?? node.value.raw, node });
        return out;
    }
    for (const key of Object.keys(node)) {
        if (key === "parent" || key === "loc" || key === "range") continue;
        const child = node[key];
        if (Array.isArray(child)) child.forEach((c) => collectStrings(c, out));
        else if (child && typeof child === "object" && typeof child.type === "string") collectStrings(child, out);
    }
    return out;
}

export default {
    meta: {
        type: "problem",
        docs: { description: "Form fields render at 16px or more on touch screens, so iOS never zooms into them." },
        messages: {
            small: "`{{token}}` sets this field's text under 16px on phones, so iOS zooms the page when it is focused. Use `text-field` (16px under a finger, 14px with a mouse) or scope the size with `pointer-fine:`.",
        },
    },
    create(context) {
        return {
            JSXOpeningElement(node) {
                if (!isFieldElement(node)) return;
                /** A wrapper component with `inputClassName` (`AdornedInput`): `className` styles its frame. */
                const wrapped =
                    elementName(node.name).endsWith("AdornedInput") ||
                    node.attributes.some((a) => a.type === "JSXAttribute" && a.name.name === "inputClassName");
                for (const attribute of node.attributes) {
                    if (attribute.type !== "JSXAttribute" || !CLASS_ATTRIBUTES.has(attribute.name.name)) continue;
                    if (wrapped && attribute.name.name === "className") continue;
                    for (const { text, node: where } of collectStrings(attribute.value, [])) {
                        for (const token of smallFieldSizes(text)) {
                            context.report({ node: where, messageId: "small", data: { token } });
                        }
                    }
                }
            },
        };
    },
};

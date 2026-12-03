import { stringScanner } from "../lib/match.js";

/** Utilities that take a colour (the border sides included). */
const COLOR_UTILITY =
    "(?:bg|text|border(?:-[xytbse])?|divide|ring|ring-offset|outline|fill|stroke|from|via|to|placeholder|decoration|shadow|caret|accent)";

/** `text-white`, `from-black/70`, `ring-white/80`: the two named colours `semantic-tokens` lets through. */
const BLACK_WHITE = new RegExp(`^!?${COLOR_UTILITY}-(?:black|white)(?:/(?:\\d+|\\[[^\\]]+\\]))?!?$`);

/** A colour literal inside an arbitrary value: `rgb(`, `rgba(`, `hsl(` / `hsla(` with numbers, `oklch(`, `#hex`. */
const LITERAL_IN_ARBITRARY =
    /\[[^\]]*(?:(?<![a-z])rgba?\(|(?<![a-z])hsla?\(\s*[\d.]|(?<![a-z])okl(?:ch|ab)\(|#[0-9a-fA-F]{3,8}\b)[^\]]*\]/;

/** The utility a class applies, without its variants (`hover:`, `data-[state=open]:`, `[&>svg]:`). */
function baseUtility(token) {
    let depth = 0;
    let start = 0;
    for (let index = 0; index < token.length; index += 1) {
        const char = token[index];
        if (char === "[") depth += 1;
        else if (char === "]") depth -= 1;
        else if (char === ":" && depth === 0) start = index + 1;
    }
    return token.slice(start);
}

/**
 * No colour literal in a class. `semantic-tokens` bans the palette steps (`bg-amber-500`); this
 * catches the two ways a raw colour still slipped through: the named `black` / `white` utilities
 * (`from-black/70`, `text-white`, `ring-white/80`) and a literal inside an arbitrary value
 * (`shadow-[0_0_0_9999px_rgb(0_0_0/0.45)]`, `bg-[#7a5cff]`). Both say a colour without saying what
 * it means: a veil over a photo is `scrim`, text on it `on-scrim`, a switch thumb `control-thumb`.
 * `hsl(var(--token))` inside an arbitrary value is fine: it still names a token.
 */
export default {
    meta: {
        type: "problem",
        docs: { description: "No black / white utilities or colour literals in a class: name the meaning with a token." },
        messages: {
            namedColour:
                "`{{utility}}` paints a raw colour. Use the token for what it means: `scrim` / `scrim-strong` (a veil over a photo), `on-scrim` / `on-scrim-edge` (text or an edge on it), `media-stage`, `control-thumb`, `on-swatch`, ….",
            literal:
                "`{{utility}}` holds a colour literal. Define a token in both panels' globals.css (`--scrim`, `--scroll-shadow`, …) and read it as `hsl(var(--token))`.",
        },
        schema: [],
    },
    create(context) {
        return stringScanner((text, node, boundaries) => {
            const tokens = text.split(/\s+/).filter(Boolean);
            tokens.forEach((token, index) => {
                if (index === 0 && boundaries.leading && !/^\s/.test(text)) return;
                if (index === tokens.length - 1 && boundaries.trailing && !/\s$/.test(text)) return;
                if (BLACK_WHITE.test(baseUtility(token))) {
                    context.report({ node, messageId: "namedColour", data: { utility: token } });
                    return;
                }
                if (/^[!\w[-]/.test(token) && !/\s/.test(token) && LITERAL_IN_ARBITRARY.test(token) && /-\[|^\[/.test(token)) {
                    context.report({ node, messageId: "literal", data: { utility: token } });
                }
            });
        });
    },
};

import { classScanner } from "../lib/match.js";

/** Utilities that paint a colour. */
const COLOUR_UTILITY =
    "(?:bg|text|border(?:-[xytbse])?|ring|outline|fill|stroke|decoration|from|via|to|shadow|caret|accent|divide)";

/**
 * Semantic tokens that resolve to a violet step in the copied admin Calm Neutral palette: the
 * primary fill and its hover (not `-primary-foreground`, which is the white text on it), the link
 * colour, the `selected` family (violet-2/3/9/11) and the `accent-subtle` family (violet-2/3/11).
 * The plain `accent` token is a neutral ink wash and stays allowed.
 */
const VIOLET_TOKEN =
    "primary(?:-hover)?|link|selected(?:-hover|-border|-edge|-foreground)?|accent-subtle(?:-foreground|-border)?";

/**
 * Violet in a class: a violet semantic token on a colour utility, any `violet-*` step (named or
 * inside an arbitrary value such as `bg-[hsl(var(--violet-3))]`) and the `brand-purple` logo tile.
 */
const VIOLET = new RegExp(`^${COLOUR_UTILITY}-(?:${VIOLET_TOKEN})$|violet-|brand-purple`);

/**
 * On raayti.com violet means "you can act here" (PLAN §3.3): CTA fills, text links, the logo tile,
 * and selection or activity inside the product mocks, plus the hero's floor light and shine. A
 * violet heading, icon disc or glow anywhere else dilutes that, and Linear's restraint is the point.
 *
 * The rule reports every violet class; `.oxlintrc.json` switches it off in the directories that own
 * violet (`src/components/{cta,link,brand}`, `src/mocks`, `src/hero`), so the allowed places stay
 * listed in config rather than hidden in the rule. Focus indication is not violet-as-brand and stays
 * allowed everywhere: the focus ring (`ring-ring`) and the `focus-halo` wash around it.
 */
export default {
    meta: {
        type: "suggestion",
        docs: { description: "Violet classes only in the marketing CTA, link, brand, mock and hero modules." },
        messages: {
            violet: "`{{token}}` is violet, which on raayti.com means action. Use it only through the CTA / text-link / logo components or inside a product mock (`src/components/{cta,link,brand}`, `src/mocks`, `src/hero`).",
        },
    },
    create(context) {
        return classScanner((utility, token, node) => {
            if (VIOLET.test(utility)) context.report({ node, messageId: "violet", data: { token } });
        });
    },
};

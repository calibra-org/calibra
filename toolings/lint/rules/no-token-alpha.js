import { stringScanner } from "../lib/match.js";

/** Utilities that take a colour (the border sides included: `border-t-border/60`). */
const COLOR_UTILITY = "(?:bg|text|border(?:-[xytbse])?|divide|ring|outline|fill|stroke|from|via|to|placeholder|decoration)";

/**
 * The semantic colour tokens both operator panels define in `globals.css` (spec
 * `apps/admin/docs/design-system.md` §2.4). Raw palette steps never reach a class, so these are the
 * only colours an opacity modifier could be stacked on.
 */
const SEMANTIC_TOKEN = [
    "background",
    "foreground(?:-heading)?",
    "card(?:-foreground)?",
    "popover(?:-foreground)?",
    "dialog(?:-foreground)?",
    "field",
    "inset",
    "muted(?:-foreground)?",
    "faint",
    "disabled",
    "link",
    "primary(?:-hover|-foreground)?",
    "secondary(?:-hover|-foreground)?",
    "accent(?:-foreground|-subtle(?:-foreground|-border)?)?",
    "pressed",
    "selected(?:-hover|-border|-edge|-foreground)?",
    "border(?:-subtle|-strong)?",
    "table-rule",
    "input(?:-hover)?",
    "control",
    "ring",
    "focus-halo",
    "overlay",
    "destructive(?:-foreground)?",
    "(?:success|warning|danger|info)(?:-subtle|-border|-dot|-solid(?:-hover)?|-emphasis|-foreground)?",
    "sidebar(?:-[a-z]+)*",
    "chart-[a-z0-9-]+",
    "viz-\\d",
    /** Meaning tokens (spec §2.10). */
    "star",
    "positive",
    "negative",
    "required",
    "changed",
    "unread(?:-dot)?",
    "notification-dot",
    "sale(?:-subtle)?",
    "drop-target",
    "drag-indicator(?:-foreground)?",
    "inverse-danger",
    "on-swatch",
    "control-thumb",
    "scroll-shadow",
    "scrim(?:-strong)?",
    "on-scrim(?:-edge)?",
    "media-stage",
    "avatar(?:-foreground)?",
    "hero-accent",
    "sparkline",
    /** The marketing site's own tokens (`apps/marketing/src/styles/tokens.css`, `--mk-*`). */
    "mk-[a-z0-9-]+",
].join("|");

/** `bg-muted/40`, `text-muted-foreground/[0.7]` — a whole utility, its variants already stripped. */
const TOKEN_ALPHA = new RegExp(`^!?(${COLOR_UTILITY})-(${SEMANTIC_TOKEN})/(\\d+|\\[[^\\]]+\\])!?$`);

/**
 * Alpha that stays (spec §2.8 "Alpha that stays", §7.4): focus halos, translucent sticky chrome
 * behind a `backdrop-blur`, and overlays on images or the inverse surface.
 */
const ALLOWED = [
    /^ring-(?:ring|danger)\/.+$/,
    /^bg-card\/(?:80|90|95)$/,
    /^bg-popover\/95$/,
    /^bg-dialog\/95$/,
    /^bg-(?:foreground|background)\/.+$/,
    /^text-background\/.+$/,
];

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
 * No opacity modifier on a semantic colour token. Every tint is its own token (`bg-inset`,
 * `border-border-subtle`, `bg-success-subtle`, `bg-selected`, `bg-accent-subtle`, …; translucent
 * washes such as `--accent` carry their alpha inside the token), so `bg-muted/40` or
 * `border-border/60` is the v1 habit that made the admin read faint and muddy. The allowlist covers
 * the alpha the spec keeps on purpose.
 */
export default {
    meta: {
        type: "suggestion",
        docs: { description: "Use a step token instead of an opacity modifier on a semantic token." },
        messages: {
            alpha: "`{{utility}}` stacks alpha on a semantic token. Use a step token (spec §2.8): `bg-inset`, `bg-accent`, `border-border-subtle`, `text-faint`, `bg-{tone}-subtle`, `bg-selected`, `bg-accent-subtle`, ….",
        },
    },
    create(context) {
        return stringScanner((text, node, boundaries) => {
            const tokens = text.split(/\s+/).filter(Boolean);
            tokens.forEach((token, index) => {
                if (index === 0 && boundaries.leading && !/^\s/.test(text)) return;
                if (index === tokens.length - 1 && boundaries.trailing && !/\s$/.test(text)) return;
                const utility = baseUtility(token);
                if (!TOKEN_ALPHA.test(utility)) return;
                if (ALLOWED.some((allowed) => allowed.test(utility.replace(/^!|!$/g, "")))) return;
                context.report({ node, messageId: "alpha", data: { utility: token } });
            });
        });
    },
};

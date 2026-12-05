import type { SVGProps } from "react";

import { DIRECTIONAL_GLYPHS, GLYPH_PATHS, type GlyphName } from "#/icons/glyph-paths";

export type HeroIconName = GlyphName;

/**
 * One of the mock's icons: the lucide glyph as a single path (`#/icons/glyph-paths`), two nodes
 * instead of lucide's three to eleven, which keeps the hero's ~45 icons inside its DOM budget. Same
 * defaults as a lucide icon (24px, 2px `currentColor` stroke, round caps and joins), so the admin's
 * class strings (`size-4`, `[&_svg]:size-3.5`, `stroke-[1.75]`) apply unchanged. The defaults are
 * `svg[data-g]` in `globals.css` (`@layer base`, under the utilities), not seven attributes on each
 * of the page's ~140 icons, which kept ~29 KB of repeats in the HTML and its RSC payload (the HTML
 * budget, `AGENTS.md` "Budgets"). A `strokeWidth` prop therefore rides as an inline style, which
 * the base rule cannot outrank. Direction-bearing glyphs carry `data-rtl-flip`, like the logical
 * aliases.
 */
export function HeroIcon({ name, strokeWidth, style, ...props }: { name: HeroIconName } & SVGProps<SVGSVGElement>) {
    return (
        <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            data-g=""
            data-rtl-flip={DIRECTIONAL_GLYPHS.has(name) ? "" : undefined}
            style={strokeWidth === undefined ? style : { ...style, strokeWidth }}
            {...props}
        >
            <path d={GLYPH_PATHS[name]} />
        </svg>
    );
}

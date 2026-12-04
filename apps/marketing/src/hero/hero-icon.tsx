import type { SVGProps } from "react";

import { DIRECTIONAL_GLYPHS, GLYPH_PATHS, type GlyphName } from "#/icons/glyph-paths";

export type HeroIconName = GlyphName;

/**
 * One of the mock's icons: the lucide glyph as a single path (`#/icons/glyph-paths`), two nodes
 * instead of lucide's three to eleven, which keeps the hero's ~45 icons inside its DOM budget. Same
 * defaults as a lucide icon (24px, 2px `currentColor` stroke, round caps and joins), so the admin's
 * class strings (`size-4`, `[&_svg]:size-3.5`, `stroke-[1.75]`) apply unchanged. Direction-bearing
 * glyphs carry `data-rtl-flip`, like the logical aliases.
 */
export function HeroIcon({ name, ...props }: { name: HeroIconName } & SVGProps<SVGSVGElement>) {
    return (
        <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            data-rtl-flip={DIRECTIONAL_GLYPHS.has(name) ? "" : undefined}
            {...props}
        >
            <path d={GLYPH_PATHS[name]} />
        </svg>
    );
}

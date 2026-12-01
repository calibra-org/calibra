import { type SectionWidth, sectionWidth } from "@calibra/composer/bazaar";

export type { SectionWidth };

/**
 * The attributes of a section's width wrapper. `data-setting-width` is the whole switch: the page's
 * `shop-grid` spans a `full` wrapper across the viewport, and the `bleed-*` helpers inside it react
 * to the same attribute. The Composer canvas previews a flip by rewriting it (no server render).
 */
export function sectionWidthAttrs(settings: Record<string, unknown>): { "data-setting-width": SectionWidth } {
    return { "data-setting-width": sectionWidth(settings) };
}

/** The `sizes` pair of a banner image (desktop artwork from `md`, phone artwork below it). */
export interface BannerSizes {
    sizes: string;
    mobileSizes: string;
}

/** A banner as wide as the page container's inner box (`max-w-shop` minus the `px-4 lg:px-6` gutter). */
export const CONTAINER_SIZES: BannerSizes = {
    sizes: "(min-width: 1344px) 1296px, calc(100vw - 48px)",
    mobileSizes: "calc(100vw - 32px)",
};

/** Edge to edge, the artwork is as wide as the viewport at every breakpoint. */
export const FULL_BLEED_SIZES: BannerSizes = { sizes: "100vw", mobileSizes: "100vw" };

/**
 * The `sizes` a width-aware banner asks the optimizer for. Contained keeps the section's own
 * container-based sizes; full is the viewport. In the Composer canvas (`edit`) the width can flip
 * without a server render, so the canvas always asks for the full-width candidates: the artwork
 * stays sharp in both looks (shoppers never pay for that).
 */
export function bannerSizes(width: SectionWidth, edit: boolean, contained: BannerSizes): BannerSizes {
    return width === "full" || edit ? FULL_BLEED_SIZES : contained;
}

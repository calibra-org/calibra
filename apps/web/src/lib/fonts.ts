import { Inter, Vazirmatn } from "next/font/google";

/** Persian/Arabic UI font, first in the `--font-sans` stack so mixed Latin runs stay in one type system. */
export const vazirmatn = Vazirmatn({
    subsets: ["arabic", "latin"],
    variable: "--font-vazirmatn",
    display: "swap",
});

/**
 * Latin fallback font. Not preloaded: Vazirmatn (first in the stack) draws Latin runs itself, so
 * Inter is only a fallback, and preloading its file competed with the LCP image on every page. The
 * `@font-face` still loads it on demand if a glyph ever falls through.
 */
export const inter = Inter({
    subsets: ["latin"],
    variable: "--font-inter",
    display: "swap",
    preload: false,
});

/** Both font CSS-variable classes, applied to `<html>` by every root layout. */
export const fontVariables = `${vazirmatn.variable} ${inter.variable}`;

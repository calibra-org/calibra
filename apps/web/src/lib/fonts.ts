import { Inter } from "next/font/google";
import localFont from "next/font/local";

/**
 * Vazirmatn, the Persian/Arabic UI font, first in the `--font-sans` stack so mixed Latin runs stay
 * in one type system. Our own subset of the upstream variable font (`scripts/build-vazirmatn-subset.mjs`,
 * docs/performance-round-2.md B1): three files of ONE family (`Vazirmatn`), told apart by
 * `unicode-range` (`src/fonts/vazirmatn/ranges.json`; `fonts.test.ts` keeps the literals below in
 * step with it), weight axis 400–900.
 *
 * - `fa` (Persian copy) and `latin` (spaces, punctuation, prices, SKUs, brand names) are preloaded:
 *   every page draws both.
 * - `rest` (the rest of the Arabic block, presentation forms, Latin Extended) is not: the browser
 *   downloads it only for a page that draws one of its characters, e.g. an Urdu or Arabic name, which
 *   then still renders in Vazirmatn.
 *
 * All three declare the family name `Vazirmatn` themselves, so they form one family; the fallback
 * face (`Vazirmatn Fallback`, Arial with Vazirmatn's metrics so the swap does not shift the layout)
 * comes from the first call and sits after every Vazirmatn face in `--font-vazirmatn`. A character
 * outside all three ranges falls through to the next fonts in the stack, as it did past Google's subsets.
 */
/**
 * Named `Vazirmatn` on purpose: `next/font` names a call's CSS variable value and its fallback face
 * after the binding (`"Vazirmatn", "Vazirmatn Fallback"`), whatever `font-family` the faces declare.
 */
const Vazirmatn = localFont({
    src: "../fonts/vazirmatn/vazirmatn-fa.woff2",
    weight: "400 900",
    style: "normal",
    display: "swap",
    variable: "--font-vazirmatn",
    declarations: [
        { prop: "font-family", value: "Vazirmatn" },
        {
            prop: "unicode-range",
            value: "U+60C,U+61B,U+61F,U+621-63A,U+640-655,U+660-66D,U+670,U+67E,U+686,U+698,U+6A9,U+6AF,U+6C0,U+6CC,U+6F0-6F9,U+200C-200F",
        },
    ],
});

const vazirmatnLatin = localFont({
    src: "../fonts/vazirmatn/vazirmatn-latin.woff2",
    weight: "400 900",
    style: "normal",
    display: "swap",
    variable: "--font-vazirmatn-latin",
    adjustFontFallback: false,
    declarations: [
        { prop: "font-family", value: "Vazirmatn" },
        {
            prop: "unicode-range",
            value: "U+0,U+D,U+20-7E,U+A0-FF,U+131,U+152-153,U+2BC,U+2C6,U+2DA,U+2DC,U+2000-200B,U+2010-2015,U+2017-201E,U+2020-2022,U+2025-2027,U+202A-2030,U+2032-2033,U+2039-203A,U+203C,U+2044,U+20AC,U+2122,U+2212,U+2215,U+FEFF,U+FFFD",
        },
    ],
});

const vazirmatnRest = localFont({
    src: "../fonts/vazirmatn/vazirmatn-rest.woff2",
    weight: "400 900",
    style: "normal",
    display: "swap",
    variable: "--font-vazirmatn-rest",
    preload: false,
    adjustFontFallback: false,
    declarations: [
        { prop: "font-family", value: "Vazirmatn" },
        {
            prop: "unicode-range",
            value: "U+100-130,U+132-151,U+154-17F,U+18F,U+192,U+1A0-1A1,U+1AF-1B0,U+1F0,U+1FA-1FF,U+218-21B,U+237,U+259,U+2C7,U+2C9,U+2D8-2D9,U+2DB,U+2DD,U+2F3,U+300-301,U+303,U+309,U+30F,U+323,U+60D,U+610-612,U+615,U+63D,U+656-658,U+65A-65B,U+66E-66F,U+671,U+674,U+679,U+67C,U+681,U+685,U+688-689,U+691,U+693,U+695-696,U+69A,U+6A0-6A1,U+6A4,U+6AA-6AD,U+6B5,U+6BA,U+6BC-6BE,U+6C1-6C3,U+6C6-6CB,U+6CD-6D0,U+6D2-6D5,U+6DC-6DE,U+6E9,U+762-763,U+2074,U+207F,U+20A3-20A4,U+20A6-20AB,U+20B1,U+20B9-20BA,U+20BC-20BD,U+2105,U+2113,U+2116,U+2126,U+212E,U+215B-215E,U+2202,U+2206,U+220E-220F,U+2211,U+221A,U+221E,U+222B,U+2248,U+2260,U+2264-2265,U+25CA,U+25CC,U+FB01-FB04,U+FB50-FB51,U+FB56-FB59,U+FB66-FB6D,U+FB7A-FB7D,U+FB88-FB95,U+FB9E-FB9F,U+FBA5,U+FBA7-FBB1,U+FBBF-FBC0,U+FBD3-FBDC,U+FBDE-FBDF,U+FBE2-FBE3,U+FBE8-FBE9,U+FBFC-FBFF,U+FD3E-FD3F,U+FDF2,U+FDFC,U+FE70-FE74,U+FE76-FEFC,U+FFFC",
        },
    ],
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

/**
 * The font CSS-variable classes, applied to `<html>` by every root layout. Only `--font-vazirmatn`
 * is read; the other two classes are listed so their `@font-face` rules ship with it.
 */
export const fontVariables = `${Vazirmatn.variable} ${vazirmatnLatin.variable} ${vazirmatnRest.variable} ${inter.variable}`;

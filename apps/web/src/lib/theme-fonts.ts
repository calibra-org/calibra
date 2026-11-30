import { IBM_Plex_Sans_Arabic, Lalezar, Noto_Kufi_Arabic, Noto_Sans_Arabic, Baloo_Bhaijaan_2 } from "next/font/google";

import { fontVariables } from "./fonts";

/**
 * The extra families of the Composer's vetted font pairings (bazaar `BAZAAR_FONT_PAIRINGS`). Each
 * was checked in a browser to draw the Persian letters (پ چ ژ گ ک ی) and the Persian digits from its
 * own Arabic subset; an Arabic font is not enough (Readex Pro and Tajawal lack them, so they are not
 * offered). Latin runs fall back to Inter. None is preloaded: the `@font-face` rules only download a
 * face when the shop's theme stylesheet points `--font-sans` / `--font-heading` at it, so a shop on
 * the default pairing (Vazirmatn) pays nothing. Kept apart from `lib/fonts.ts` so the default
 * template's stylesheet never carries these rules.
 */
const lalezar = Lalezar({
    weight: "400",
    subsets: ["arabic", "latin"],
    variable: "--font-lalezar",
    display: "swap",
    preload: false,
});

const plexArabic = IBM_Plex_Sans_Arabic({
    weight: ["400", "500", "700"],
    subsets: ["arabic", "latin"],
    variable: "--font-plex-arabic",
    display: "swap",
    preload: false,
});

const notoKufi = Noto_Kufi_Arabic({
    subsets: ["arabic", "latin"],
    variable: "--font-noto-kufi",
    display: "swap",
    preload: false,
});

const notoSansArabic = Noto_Sans_Arabic({
    subsets: ["arabic", "latin"],
    variable: "--font-noto-sans-arabic",
    display: "swap",
    preload: false,
});

const baloo = Baloo_Bhaijaan_2({
    subsets: ["arabic", "latin"],
    variable: "--font-baloo",
    display: "swap",
    preload: false,
});

/** The base fonts plus every pairing family, as CSS-variable classes for `<html>` (bazaar + editor roots). */
export const themeFontVariables = [
    fontVariables,
    lalezar.variable,
    plexArabic.variable,
    notoKufi.variable,
    notoSansArabic.variable,
    baloo.variable,
].join(" ");

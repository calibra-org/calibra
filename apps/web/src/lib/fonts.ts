import { Inter, Vazirmatn } from "next/font/google";

/** Persian/Arabic UI font, first in the `--font-sans` stack so mixed Latin runs stay in one type system. */
export const vazirmatn = Vazirmatn({
    subsets: ["arabic", "latin"],
    variable: "--font-vazirmatn",
    display: "swap",
});

/** Latin fallback font. */
export const inter = Inter({
    subsets: ["latin"],
    variable: "--font-inter",
    display: "swap",
});

/** Both font CSS-variable classes, applied to `<html>` by every root layout. */
export const fontVariables = `${vazirmatn.variable} ${inter.variable}`;

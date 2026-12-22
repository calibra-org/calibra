/** `logo512` is the square the `Organization` JSON-LD shows in search results; `render-brand.mjs` writes it. */
export const brandFiles = {
    logo512: "/brand/icon-512-maskable.png",
};

/** The brand's Latin name, for `alternateName` in structured data; the page itself never shows it. */
export const brandLatinName = "Raayti";

/**
 * The palette on the brand page, in its order, by the Persian name's key in `brandPage.colours`. The
 * drawings use the same values (`scripts/brand-shapes.mjs` `PALETTE`; `brand-files.test.ts` compares).
 */
export const brandPalette = [
    { key: "purple", name: "Raayti Purple", hex: "#7A5CFF" },
    { key: "violet", name: "Violet", hex: "#9B7BFF" },
    { key: "lavender", name: "Lavender", hex: "#D7C6FF" },
    { key: "ink", name: "Ink", hex: "#0B0A14" },
    { key: "slate", name: "Slate", hex: "#48465C" },
    { key: "cloud", name: "Cloud", hex: "#F5F4FA" },
] as const;

/** The address of a file in `public/brand` (written by `scripts/render-brand.mjs`). */
export function brandFile(name: string): string {
    return `/brand/${name}`;
}

/** Every file in one archive. */
export const brandArchive = brandFile("raayti-brand.zip");

/**
 * The owner's logo files (PLAN §6 owner input #2). `logo512` stays `null` until the owner's SVG lands
 * and `public/brand/logo-512.png` is exported from it; while it is `null` the `Organization` JSON-LD
 * carries no `logo` (a placeholder tile would become the company's logo in search results). The
 * favicon (`src/app/icon.svg`), the touch icon and the manifest's maskable icon are the logo slot's
 * placeholder tile until then, replaced together with `components/brand/logo-slot.tsx`.
 */
export const brandFiles: { logo512: string | null } = {
    logo512: null,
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

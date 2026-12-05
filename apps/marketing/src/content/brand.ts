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

import { logoUrl, providerBrand } from "@calibra/shared/provider-logos";

/**
 * Official carrier logos keyed by the API's `carrier.code`, from the shared third-party logo
 * registry (`@calibra/shared/provider-logos`). Iran Post's Pishtaz and Sefareshi services share the
 * national post's mark. Codes without a logo (the shop's own courier, pickup, `other`) render the
 * template's icon instead.
 */
export function carrierLogoSrc(code: string | null | undefined): string | null {
    const brand = providerBrand(code);
    return brand?.kind === "carrier" && brand.logo ? logoUrl(brand.logo) : null;
}

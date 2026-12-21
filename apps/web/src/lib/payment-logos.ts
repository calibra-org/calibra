import { logoUrl, providerBrand } from "@raayti/shared/provider-logos";

/**
 * The official logo of a payment gateway by the API's method `code`, from the shared third-party logo
 * registry (`@raayti/shared/provider-logos`). A method without one renders the template's icon instead.
 */
export function gatewayLogoSrc(code: string | null | undefined): string | null {
    const brand = providerBrand(code);
    return brand?.kind === "payment" && brand.logo ? logoUrl(brand.logo) : null;
}

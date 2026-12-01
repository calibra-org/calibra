/** The shop the signed-in owner manages, as the admin chrome shows it. */
export interface AdminShop {
    name: string;
    slug: string;
    /** The live storefront origin (no trailing slash), see `resolveStorefrontUrl`. */
    storefront_url: string;
}

export function toAdminShop(input: { name: string; slug: string; storefrontUrl: string }): AdminShop {
    return { name: input.name, slug: input.slug, storefront_url: input.storefrontUrl };
}

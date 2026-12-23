import { storefrontString } from "#/mocks/storefront-card/storefront-strings";

/** The storefront labels the preview prints, from the storefront's own catalogue (drift-tested), read on the server. */
export function previewStrings() {
    return {
        search: storefrontString("bazaar/shell:searchPlaceholder"),
        signIn: storefrontString("bazaar/shell:signInOrUp"),
        categories: storefrontString("bazaar/shell:categories"),
        deals: storefrontString("bazaar/shell:deals"),
        promise: storefrontString("bazaar/home:hero.catalogEmpty"),
        cta: storefrontString("bazaar/home:hero.brandCta"),
        newest: storefrontString("bazaar/home:newest"),
        seeAll: storefrontString("bazaar/common:seeAll"),
        /** The button on a seeded banner (`BANNER_CTA`, `unpublished_design.ts`). */
        bannerCta: "مشاهده و خرید",
        currency: "تومان",
    };
}

export type PreviewStrings = ReturnType<typeof previewStrings>;

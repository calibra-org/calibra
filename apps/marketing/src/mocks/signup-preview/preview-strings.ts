import { storefrontString } from "#/mocks/storefront-card/storefront-strings";

/** The storefront labels the preview prints, from the storefront's own catalogue (drift-tested), read on the server. */
export function previewStrings() {
    return {
        search: storefrontString("bazaar/shell:searchPlaceholder"),
        searchIn: storefrontString("bazaar/shell:searchIn"),
        signIn: storefrontString("bazaar/shell:signInOrUp"),
        categories: storefrontString("bazaar/shell:categories"),
        deals: storefrontString("bazaar/shell:deals"),
        promise: storefrontString("bazaar/home:hero.catalogEmpty"),
        cta: storefrontString("bazaar/home:hero.brandCta"),
        address: storefrontString("delivery.chooseAddress"),
        city: storefrontString("delivery.chooseCityShort"),
        shortDeals: storefrontString("bazaar/home:shortcuts.deals"),
        bestSellers: storefrontString("bazaar/home:shortcuts.bestSellers"),
        shortNewest: storefrontString("bazaar/home:shortcuts.newest"),
        featured: storefrontString("bazaar/home:shortcuts.featured"),
        shortCategories: storefrontString("bazaar/home:shortcuts.categories"),
        brands: storefrontString("bazaar/home:shortcuts.brands"),
        orders: storefrontString("bazaar/home:shortcuts.orders"),
        lists: storefrontString("bazaar/home:shortcuts.lists"),
        stripCta: storefrontString("bazaar/home:promo.cta"),
        offersCta: storefrontString("bazaar/home:offers.cta"),
        /** The deals' countdown, stopped. */
        clock: ["۰۷", "۲۴", "۱۲"],
        seeAll: storefrontString("bazaar/common:seeAll"),
        /** The button on a seeded banner (`BANNER_CTA`, `unpublished_design.ts`). */
        bannerCta: "مشاهده و خرید",
        currency: "تومان",
    };
}

export type PreviewStrings = ReturnType<typeof previewStrings>;

import { defineRoute, type RouteOptions } from "./route";

/**
 * The storefront's public pages, declared once for every app that links into a shop.
 *
 * The paths are the PUBLIC, locale-less paths a shopper sees (`/product/<slug>`), the same in every
 * shop template: the proxy rewrites them into the template's own tree, and `route-parity.test.ts`
 * keeps every template serving each of them. The storefront builds its table with its own segment
 * encoder (`pathSegment`: Persian letters stay UTF-8); the operator panels build it with the default
 * one and put the path on the shop's origin with `absoluteHref` (a "View on shop" link).
 *
 * Parameter names are the storefront's app-directory folders (`product/[slug]`), so the storefront's
 * route-tree test can check this table against both template trees.
 */
export function createShopRoutes(options?: RouteOptions) {
    const route = <const T extends `/${string}`>(template: T) => defineRoute(template, options);
    return {
        home: route("/"),
        products: route("/products"),
        product: route("/product/:slug"),
        productReview: route("/product/:slug/review"),
        categories: route("/categories"),
        category: route("/category/:slug"),
        collection: route("/collections/:slug"),
        brands: route("/brands"),
        deals: route("/deals"),
        search: route("/search"),
        page: route("/pages/:id"),
        /** The blog (`/blog`): its first page; later pages are `blogPage` (`/blog/page/1` is a 301 to `/blog`). */
        blog: route("/blog"),
        blogPage: route("/blog/page/:page"),
        /** A post by its slug (the folder takes the id the proxy rewrites the slug to, like `page`). */
        post: route("/blog/:id"),
        /** A post's draft preview (`?t=` token); the proxy renders it from the `blog/preview/[id]` folder. */
        postPreview: route("/blog/_preview/:id"),
        /** A blog category's archive by its slug (the folder takes the id the proxy rewrites the slug to). */
        blogCategory: route("/blog/category/:id"),
        blogCategoryPage: route("/blog/category/:id/page/:page"),
        /** A blog tag's archive by its slug (the folder takes the id, like `blogCategory`). */
        blogTag: route("/blog/tag/:id"),
        blogTagPage: route("/blog/tag/:id/page/:page"),
        cart: route("/cart"),
        checkout: {
            start: route("/checkout"),
            success: route("/checkout/success"),
            failed: route("/checkout/failed"),
        },
        /**
         * A sales invoice's payable link. The proxy renders it from the fixed `i` folder with the token in
         * `?t=`, so a secret never becomes a route segment (a cached shell per link; docs/invoices.md §7.1).
         */
        invoice: route("/i/:token"),
        login: route("/login"),
        verifyEmail: route("/verify-email"),
        alertsUnsubscribe: route("/alerts/unsubscribe"),
        account: {
            overview: route("/account"),
            profile: route("/account/profile"),
            addresses: route("/account/addresses"),
            alerts: route("/account/alerts"),
            downloads: route("/account/downloads"),
            lists: route("/account/lists"),
            list: route("/account/lists/:id"),
            orders: route("/account/orders"),
            order: route("/account/orders/:id"),
            orderInvoice: route("/account/orders/:id/invoice"),
            orderReturn: route("/account/orders/:id/return"),
            returns: route("/account/returns"),
            return: route("/account/returns/:id"),
            reviews: route("/account/reviews"),
            recentlyViewed: route("/account/recently-viewed"),
        },
    } as const;
}

/** The storefront's route table, as {@link createShopRoutes} builds it. */
export type ShopRoutes = ReturnType<typeof createShopRoutes>;

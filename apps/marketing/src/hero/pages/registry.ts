"use client";

import type { ComponentType } from "react";

import type { LazyHeroPageId } from "../nav";

/**
 * One dynamic import per page, so each is its own chunk, fetched only when the visitor hovers or
 * opens it in the hero (`hero-nav.tsx`). A failed fetch is forgotten, so the next try goes again.
 */
const LOADERS: Readonly<Record<LazyHeroPageId, () => Promise<{ default: ComponentType }>>> = {
    analytics: () => import("./analytics"),
    orders: () => import("./orders"),
    returns: () => import("./returns"),
    customers: () => import("./customers"),
    products: () => import("./products"),
    categories: () => import("./categories"),
    tags: () => import("./tags"),
    brands: () => import("./brands"),
    attributes: () => import("./attributes"),
    reviews: () => import("./reviews"),
    media: () => import("./media"),
    coupons: () => import("./coupons"),
    deals: () => import("./deals"),
    collections: () => import("./collections"),
    design: () => import("./design"),
    pages: () => import("./shop-pages"),
    templates: () => import("./templates"),
    settings: () => import("./settings"),
};

const loaded = new Map<LazyHeroPageId, Promise<ComponentType>>();

export function loadPage(id: LazyHeroPageId): Promise<ComponentType> {
    let page = loaded.get(id);
    if (page === undefined) {
        page = LOADERS[id]().then((module) => module.default);
        page.catch(() => loaded.delete(id));
        loaded.set(id, page);
    }
    return page;
}

let notifications: Promise<typeof import("./notifications")> | undefined;

/** The bell's popover and its rows, one chunk, fetched on the first click (or hover) of the bell. */
export function loadNotifications(): Promise<typeof import("./notifications")> {
    if (notifications === undefined) {
        notifications = import("./notifications");
        notifications.catch(() => {
            notifications = undefined;
        });
    }
    return notifications;
}

import { type LucideIcon, Sparkles, Star, ThumbsUp } from "lucide-react";
import type { useTranslations } from "next-intl";

import { routes } from "#/lib/routes";

import type { CategoryNode } from "../../lib/category-tree";
import { settingText } from "../../lib/home";

import type { HomeContext } from "./context";

/**
 * The heading of every home section whose words depend on the design or on a fact about its data
 * (title, icon, "see all" target). One place, because a section and its loading state both draw it:
 * the heading is on screen from the start and never changes when the products arrive.
 */

type Settings = Record<string, unknown>;
export type HomeT = ReturnType<typeof useTranslations<"bazaar.home">>;

export interface RailHeading {
    title: string;
    icon?: LucideIcon;
    href?: string;
}

/** The merchant's text of `key` in this locale, or `null` (the template's own copy then). */
export const own = (settings: Settings, key: string, context: Pick<HomeContext, "locale">) =>
    settingText(settings[key], context.locale);

export function dealsTitle(t: HomeT, settings: Settings, context: HomeContext): string {
    return own(settings, "title", context) ?? t("deals");
}

export function newestHeading(t: HomeT, settings: Settings, context: HomeContext): RailHeading {
    return {
        title: own(settings, "title", context) ?? t("newest"),
        icon: Sparkles,
        href: routes.products.generate(undefined, { sort: "newest" }),
    };
}

export function topRatedHeading(t: HomeT, settings: Settings, context: HomeContext): RailHeading {
    return { title: own(settings, "title", context) ?? t("topRated"), icon: Star };
}

export function featuredHeading(t: HomeT, settings: Settings, context: HomeContext): RailHeading {
    return {
        title: own(settings, "featured_title", context) ?? t("featured", { shop: context.shell.brand.name }),
        icon: ThumbsUp,
        href: routes.products.generate(undefined, { featured: "1" }),
    };
}

export function brandsTitle(t: HomeT, settings: Settings, context: HomeContext): string {
    return own(settings, "title", context) ?? t("brands", { shop: context.shell.brand.name });
}

/** `bySales`: the shop's rank is based on real sales, so "best sellers" is honest (W15). */
export function bestSellersTitle(
    t: HomeT,
    settings: Settings,
    context: HomeContext,
    { bySales, trending }: { bySales: boolean; trending: boolean },
): string {
    const title = own(settings, "title", context);
    if (title) return title;
    if (trending) return t("trending");
    return bySales ? t("bestSellers") : t("mostViewed");
}

/** The public fallback's heading of "Related to items you viewed". */
export function forYouHeading(t: HomeT, settings: Settings, context: HomeContext, bySales: boolean): Required<RailHeading> {
    const newest = settings.fallback === "newest";
    const ranked = bySales ? t("bestSellers") : t("mostViewed");
    return {
        title: own(settings, "title", context) ?? (newest ? t("newest") : ranked),
        icon: Sparkles,
        href: routes.products.generate(undefined, { sort: newest ? "newest" : "popularity" }),
    };
}

/** An offer card's title and target: the category's offers when it has some, else its best products. */
export function offerHeading(
    t: HomeT,
    node: Pick<CategoryNode, "id" | "name" | "href">,
    onSale: boolean,
): { title: string; href: string } {
    return {
        title: t(onSale ? "offers.titleOnSale" : "offers.title", { category: node.name }),
        href: onSale ? routes.products.generate(undefined, { category: node.id, on_sale: "1" }) : node.href,
    };
}

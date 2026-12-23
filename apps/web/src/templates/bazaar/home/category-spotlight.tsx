import { useTranslations } from "next-intl";

import type { CardProduct } from "#/lib/client/card-product";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import type { CategoryNode } from "../lib/category-tree";
import { ProductCard } from "../product/product-card";
import type { TitleAttrs } from "../product/product-rail";
import { ProductCardSkeleton } from "../product/skeletons";
import { CategoryIcon } from "../ui/category-icon";
import { ChevronForward } from "../ui/layout";
import { buttonClasses, chipClasses } from "../ui/styles";

import type { CardShape } from "./shapes";

/**
 * A category stage: the category's name (or the merchant's own heading) with its icon, its
 * sub-categories as chips (optional), and four of its popular products, on a theme tone. Two cards
 * per row on phones, four on desktop. Renders nothing without products.
 */
export function CategorySpotlight({
    category,
    title,
    titleAttrs,
    products,
    pending,
    subcategories,
    surface,
}: {
    /** The category (from the menu tree when it is there; else `icon: null` draws the generic glyph). */
    category: Pick<CategoryNode, "name" | "href" | "icon" | "iconNode">;
    title: string | null;
    titleAttrs?: TitleAttrs;
    products: readonly CardProduct[];
    /** The products are still on their way: draw these card placeholders in their places. */
    pending?: readonly CardShape[];
    /** Sub-category chips (already limited by the caller); empty hides the row. */
    subcategories: readonly Pick<CategoryNode, "id" | "name" | "href">[];
    /** Tone classes (`toneClasses()`). */
    surface: string;
}) {
    const t = useTranslations("bazaar.common");
    if (products.length === 0 && !pending) return null;
    const heading = title || category.name;
    return (
        <section aria-label={heading} className={cn("flex flex-col gap-4 rounded-banner p-4 lg:p-6", surface)}>
            <div className="flex items-center gap-3">
                <span className="grid size-11 shrink-0 place-items-center rounded-full bg-surface text-accent-ink shadow-xs">
                    <CategoryIcon node={category} strokeWidth={1.6} className="size-5.5" />
                </span>
                <h2 className="min-w-0 flex-1 truncate text-title-sm font-black lg:text-headline" {...titleAttrs}>
                    {heading}
                </h2>
                <ShopLink
                    href={category.href as never}
                    className={buttonClasses({ variant: "outline", size: "sm", className: "shrink-0" })}
                >
                    {t("seeAll")}
                    <ChevronForward className="size-3.5" />
                </ShopLink>
            </div>
            {subcategories.length > 0 ? (
                <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 scrollbar-none lg:mx-0 lg:flex-wrap lg:px-0">
                    {subcategories.map((child) => (
                        <li key={child.id}>
                            <ShopLink href={child.href as never} className={chipClasses({ className: "bg-surface" })}>
                                {child.name}
                            </ShopLink>
                        </li>
                    ))}
                </ul>
            ) : null}
            <ul className="grid grid-cols-2 gap-2 lg:grid-cols-4 lg:gap-3">
                {pending?.map((card, index) => (
                    <li key={index} aria-hidden="true" className="overflow-hidden rounded-tile bg-surface">
                        <ProductCardSkeleton variant="compact" countdown={card.countdown} sold={card.sold} />
                    </li>
                ))}
                {products.slice(0, 4).map((product) => (
                    <li key={product.id} className="overflow-hidden rounded-tile bg-surface">
                        <ProductCard product={product} variant="compact" />
                    </li>
                ))}
            </ul>
        </section>
    );
}

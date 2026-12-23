import { Tag, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import Image from "next/image";

import type { CardProduct } from "#/lib/client/card-product";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import type { CategoryNode } from "../lib/category-tree";
import type { PriceBucket } from "../lib/filter-model";
import { chunk } from "../lib/rail";
import { ProductCard } from "../product/product-card";
import { CategoryIcon } from "../ui/category-icon";
import { ChipLink } from "../ui/chip";
import { SectionHeader } from "../ui/layout";
import { Rail } from "../ui/rail";
import { FOCUS_RING } from "../ui/styles";

import { CHIP_LINE, RANKED_COLUMN, RANKED_ITEM, RANKED_ROWS, RANKED_SECTION, TILES_ROW } from "./frame";

/**
 * Sub-category tiles: a round image (else the category's `CategoryIcon`) over a
 * two-line label. One scrolling row on phones, a wrapping grid from `lg`. `picturesPending` leaves the
 * round frame of a tile without its own image empty: the page is still picking a photo for it.
 */
export function SubcategoryTiles({
    title,
    nodes,
    picturesPending = false,
    className,
}: {
    title: string;
    nodes: CategoryNode[];
    picturesPending?: boolean;
    className?: string;
}) {
    if (nodes.length === 0) return null;
    return (
        <section aria-label={title} className={cn("flex flex-col gap-3", className)}>
            <SectionHeader title={title} />
            <ul className={TILES_ROW}>
                {nodes.map((node) => (
                    <li key={node.id} className="w-21 shrink-0 lg:w-auto">
                        <ShopLink
                            href={node.href}
                            className={cn("group flex flex-col items-center gap-2 rounded-tile p-1 text-center", FOCUS_RING)}
                        >
                            <span className="relative grid size-18 place-items-center overflow-hidden rounded-full bg-accent-soft text-accent-ink ring-1 ring-divider transition-shadow group-hover:shadow-card-hover lg:size-24">
                                {node.image ? (
                                    <Image
                                        src={node.image}
                                        alt=""
                                        fill
                                        sizes="96px"
                                        className="object-contain p-2 mix-blend-multiply"
                                    />
                                ) : picturesPending ? null : (
                                    <CategoryIcon node={node} strokeWidth={1.5} className="size-7 lg:size-9" />
                                )}
                            </span>
                            <span className="line-clamp-2 text-body-sm leading-5 font-medium text-foreground group-hover:text-accent-ink">
                                {node.name}
                            </span>
                        </ShopLink>
                    </li>
                ))}
            </ul>
        </section>
    );
}

/** The direct sub-categories as chips, above a category's listing. */
export function SubcategoryChips({ nodes }: { nodes: CategoryNode[] }) {
    const t = useTranslations("bazaar.catalog");
    if (nodes.length === 0) return null;
    return (
        <nav aria-label={t("subcategories")} data-drag-scroll="" className={CHIP_LINE}>
            {nodes.map((node) => (
                <ChipLink key={node.id} href={node.href}>
                    {node.name}
                </ChipLink>
            ))}
        </nav>
    );
}

/** Price shortcut tiles ("under A", "A to B", "over B") linking to the filtered listing. */
export function PriceTiles({
    title,
    buckets,
    hrefFor,
    labelFor,
    icon: Icon = Tag,
}: {
    title: string;
    buckets: PriceBucket[];
    hrefFor: (bucket: PriceBucket) => string;
    labelFor: (bucket: PriceBucket) => string;
    icon?: LucideIcon;
}) {
    if (buckets.length === 0) return null;
    return (
        <section aria-label={title} className="flex flex-col gap-3">
            <SectionHeader title={title} />
            <ul className="grid grid-cols-3 gap-2 lg:gap-4">
                {buckets.map((bucket) => (
                    <li key={`${bucket.min}-${bucket.max}`}>
                        <ShopLink
                            href={hrefFor(bucket)}
                            className={cn(
                                "flex h-full min-h-16 flex-col items-center justify-center gap-1 rounded-tile border border-divider bg-surface px-2 py-3 text-center text-body-sm font-bold text-foreground transition-colors hover:border-accent-ink hover:text-accent-ink lg:min-h-20 lg:flex-row lg:gap-2 lg:text-body",
                                FOCUS_RING,
                            )}
                        >
                            <Icon aria-hidden="true" className="size-4 shrink-0 text-accent-ink" />
                            <span className="tabular-nums">{labelFor(bucket)}</span>
                        </ShopLink>
                    </li>
                ))}
            </ul>
        </section>
    );
}

/**
 * A ranked best-seller list: columns of three `ranked` rows. Phones swipe column by column; desktop
 * shows up to four columns side by side, separated by hairlines.
 */
export function RankedList({
    title,
    products,
    href,
    icon,
}: {
    title: string;
    products: readonly CardProduct[];
    href?: string;
    icon?: LucideIcon;
}) {
    const t = useTranslations("bazaar.common");
    if (products.length === 0) return null;
    const columns = chunk(products, RANKED_ROWS);
    return (
        <section aria-label={title} className={RANKED_SECTION}>
            <SectionHeader title={title} href={href} icon={icon} linkLabel={t("seeAll")} />
            <Rail label={title} itemClassName={RANKED_ITEM}>
                {columns.map((column, c) => (
                    <ol key={c} start={c * RANKED_ROWS + 1} className={RANKED_COLUMN}>
                        {column.map((product, r) => (
                            <li key={product.id}>
                                <ProductCard product={product} variant="ranked" rank={c * RANKED_ROWS + r + 1} />
                            </li>
                        ))}
                    </ol>
                ))}
            </Rail>
        </section>
    );
}

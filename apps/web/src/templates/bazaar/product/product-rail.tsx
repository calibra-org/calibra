import { BadgePercent, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { CardProduct } from "#/lib/client/card-product";
import { cn } from "#/templates/bazaar/lib/cn";

import { onlyLiveDeals } from "../lib/product";
import { ButtonLink } from "../ui/button";
import { Countdown } from "../ui/countdown";
import { ChevronForward, SectionHeader } from "../ui/layout";
import { Rail } from "../ui/rail";

import { ProductCard } from "./product-card";

/** Attributes for the element that renders a rail's title (the Composer's in-place text marker). */
export type TitleAttrs = { [key: `data-${string}`]: string | undefined };

/**
 * A titled rail of compact product cards (home, PDP related, cart suggestions). Renders nothing for
 * an empty list (no placeholder products). `variant="boxed"` sits the rail in a bordered tile on
 * desktop.
 */
export function ProductRail({
    title,
    products,
    href,
    icon,
    subtitle,
    variant = "plain",
    priority = false,
    titleAttrs,
    subtitleAttrs,
    note,
    markRecs = false,
    dismiss,
    lazy = false,
    ariaLabel,
    className,
}: {
    title: ReactNode;
    products: readonly CardProduct[];
    href?: string;
    icon?: LucideIcon;
    subtitle?: string;
    variant?: "plain" | "boxed";
    /** Eager-load the first two images (an above-the-fold rail). */
    priority?: boolean;
    /** Spread on the title text (the Composer marks it editable in place). */
    titleAttrs?: TitleAttrs;
    subtitleAttrs?: TitleAttrs;
    /**
     * The line under the header (a personal rail's subtitle and "Why am I seeing these?"), passed in
     * both variants of a personal island (hidden in the fallback) so a swap never shifts the rail.
     */
    note?: ReactNode;
    /** Mark the cards as recommended items (`data-rec-id`) for click measurement. */
    markRecs?: boolean;
    /** "Not interested" on each card (personal rails only). */
    dismiss?: { label: string; onDismiss: (productId: number) => void };
    /** Load every image lazily at low priority (a suggestion rail must never become the page's LCP). */
    lazy?: boolean;
    /** The rail's accessible name when the title is not plain text (the single-seed title). */
    ariaLabel?: string;
    className?: string;
}) {
    if (products.length === 0) return null;
    const label = ariaLabel ?? (typeof title === "string" ? title : undefined);
    return (
        <section
            aria-label={label}
            className={cn(
                "flex flex-col gap-3",
                variant === "boxed" && "lg:rounded-banner lg:border lg:border-divider lg:p-4",
                className,
            )}
        >
            <SectionHeader
                title={titleAttrs ? <span {...titleAttrs}>{title}</span> : title}
                subtitle={subtitle && subtitleAttrs ? <span {...subtitleAttrs}>{subtitle}</span> : subtitle}
                icon={icon}
                href={href}
            />
            {note}
            <Rail label={label ?? ""} itemClassName="w-38 lg:w-42">
                {products.map((product, index) => (
                    <ProductCard
                        key={product.id}
                        product={product}
                        variant="compact"
                        priority={!lazy && priority && index < 2}
                        recId={markRecs ? product.id : undefined}
                        dismiss={dismiss}
                    />
                ))}
            </Rail>
        </section>
    );
}

/**
 * The time-limited deals band: an accent gradient strip with a start block (icon, title, countdown
 * to the soonest sale end, "see all") and compact cards on white tiles. Defensively keeps only
 * products the API reports on sale now; renders nothing when none are left.
 */
export function DealsRail({
    title,
    products,
    endsAt,
    href,
    titleAttrs,
    note,
    badgeFor,
    markRecs = false,
    dismiss,
    className,
}: {
    title: string;
    products: readonly CardProduct[];
    /** The soonest live `sale_ends_at` (`soonestSaleEnd()`); omit to hide the countdown. */
    endsAt?: string | null;
    href?: string;
    /** Spread on the title text (the Composer marks it editable in place). */
    titleAttrs?: TitleAttrs;
    /**
     * A line under the title (the personal mode's subtitle and "Why am I seeing these?"). The personal
     * island passes it in both variants (hidden in the fallback), so a swap never shifts the band.
     */
    note?: ReactNode;
    /** A card badge per product (the price-drop label). */
    badgeFor?: (productId: number) => string | undefined;
    /** Mark the cards as recommended items (`data-rec-id`) for click measurement. */
    markRecs?: boolean;
    /** "Not interested" on each card (the personal band only). */
    dismiss?: { label: string; onDismiss: (productId: number) => void };
    className?: string;
}) {
    const t = useTranslations("bazaar.common");
    const deals = onlyLiveDeals(products);
    if (deals.length === 0) return null;
    return (
        <section
            aria-label={title}
            className={cn(
                "-mx-4 bg-linear-to-l from-deal to-deal-strong px-2 py-3 lg:mx-0 lg:rounded-banner lg:px-3 lg:py-4 rtl:bg-linear-to-r",
                className,
            )}
        >
            <div className="flex items-stretch gap-2">
                <div className="flex w-28 shrink-0 flex-col items-center justify-center gap-2 px-1 text-center text-deal-foreground lg:w-36">
                    <BadgePercent aria-hidden="true" className="size-9 fill-deal-foreground/20" strokeWidth={1.6} />
                    <h2 className="text-title-sm leading-6 font-black" {...titleAttrs}>
                        {title}
                    </h2>
                    {note}
                    {endsAt ? <Countdown endsAt={endsAt} tone="onDeal" size="sm" /> : null}
                    {href ? (
                        <ButtonLink href={href} variant="on-deal" size="sm" iconEnd={<ChevronForward className="size-3.5" />}>
                            {t("seeAll")}
                        </ButtonLink>
                    ) : null}
                </div>
                <div className="min-w-0 flex-1">
                    <Rail label={title} itemClassName="w-38 lg:w-42" className="gap-1">
                        {deals.map((product) => (
                            <ProductCard
                                key={product.id}
                                product={product}
                                variant="compact"
                                showCountdown={false}
                                badge={badgeFor?.(product.id)}
                                recId={markRecs ? product.id : undefined}
                                dismiss={dismiss}
                                className="rounded-tile"
                            />
                        ))}
                    </Rail>
                </div>
            </div>
        </section>
    );
}

import { BadgePercent, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { ButtonLink } from "../ui/button";
import { Skeleton, SkeletonText } from "../ui/feedback";
import { ChevronForward, SectionHeader } from "../ui/layout";

import {
    CARD_DETAILS,
    CARD_FOOT,
    CARD_FRAME,
    CARD_IMAGE_BOX,
    CARD_TITLE,
    CARD_TITLE_LINES,
    DEALS_BAND,
    DEALS_ROW,
    DEALS_START,
    DEALS_TITLE,
    PRICE_CURRENT,
    PRICE_SIZE,
    PRICE_STACK,
    PRICE_WAS_ROW,
    RAIL_ITEM,
    RAIL_SECTION,
    RAIL_SECTION_BOXED,
} from "./card-frame";

/**
 * Loading states of the product cards and rails, drawn on the same frames (`card-frame.ts`) as the
 * real ones, so the cards land on the pixels their placeholders held. All are decorative
 * (`aria-hidden`): the page's own skeleton carries `aria-busy` and the one loading text.
 */

/** A price that is still loading (`PriceBlock`, stacked). `was` keeps the struck-price row, as cards do. */
export function PriceSkeleton({
    size = "md",
    align = "end",
    was = false,
    className,
}: {
    size?: "sm" | "md" | "lg";
    align?: "start" | "end";
    was?: boolean;
    className?: string;
}) {
    return (
        <span aria-hidden="true" className={cn(PRICE_STACK, align === "end" ? "items-end" : "items-start", className)}>
            <span className={cn(PRICE_CURRENT, "relative w-[5.5em]", PRICE_SIZE[size].price)}>
                <span>{"\u00a0"}</span>
                <span className="text-caption font-medium">{"\u00a0"}</span>
                <Skeleton shape="line" className="absolute inset-x-0 top-1/2 h-[0.8em] -translate-y-1/2" />
            </span>
            {was ? <span className={PRICE_WAS_ROW} /> : null}
        </span>
    );
}

/** A small `Countdown` before its clock runs: the boxes are 20px, its line 24px (the colons' line box). */
export function CountdownSkeleton({ className, barClassName }: { className?: string; barClassName?: string }) {
    return (
        <span aria-hidden="true" className={cn("flex h-6 items-center", className)}>
            <Skeleton className={cn("h-5 w-19 rounded-[0.3rem]", barClassName)} />
        </span>
    );
}

/**
 * One product card that is still loading, same variants as `ProductCard`. `rating`, `countdown`
 * and `sold` (a capped deal's meter) add the rows only some products have: turn them on where the
 * list is known to have them. In a rail or grid row the tallest card sets the height for all.
 */
export function ProductCardSkeleton({
    variant = "grid",
    rating = false,
    countdown = false,
    sold = false,
    className,
}: {
    variant?: "compact" | "grid" | "row" | "mini";
    rating?: boolean;
    countdown?: boolean;
    sold?: boolean;
    className?: string;
}) {
    const image = <Skeleton className={cn("shrink-0", CARD_IMAGE_BOX[variant])} />;
    const title = (
        <SkeletonText
            lines={2}
            widths={["w-11/12", "w-3/5"]}
            className={cn(CARD_TITLE, CARD_TITLE_LINES[variant], "line-clamp-none overflow-hidden lg:line-clamp-none")}
        />
    );
    const stars = rating ? <SkeletonText className="text-caption" widths={["w-14"]} /> : null;

    if (variant === "mini") {
        return (
            <div aria-hidden="true" className={cn(CARD_FRAME.mini, className)}>
                {image}
                <div className={CARD_DETAILS.mini}>
                    {title}
                    <PriceSkeleton size="sm" />
                </div>
                <Skeleton className="size-8 shrink-0 rounded-control" />
            </div>
        );
    }
    if (variant === "row") {
        return (
            <div aria-hidden="true" className={cn(CARD_FRAME.row, className)}>
                {image}
                <div className={CARD_DETAILS.row}>
                    {title}
                    {stars}
                    <PriceSkeleton size="sm" className="mt-auto" />
                </div>
            </div>
        );
    }
    return (
        <div aria-hidden="true" className={cn(CARD_FRAME[variant], className)}>
            {image}
            {title}
            {variant === "grid" ? stars : null}
            <div className={CARD_FOOT}>
                {countdown ? <CountdownSkeleton className="self-end" /> : null}
                {sold ? (
                    <div className="flex flex-col gap-1">
                        <SkeletonText className="text-caption leading-4" widths={["w-1/2"]} />
                        <Skeleton shape="line" className="h-1.5 w-full" />
                    </div>
                ) : null}
                <PriceSkeleton size={variant === "compact" ? "sm" : "md"} was />
            </div>
        </div>
    );
}

/** A row of compact card placeholders, cut at the edge like a rail at its start. */
function RailCards({
    count,
    countdown = false,
    sold,
    className,
    cardClassName,
}: {
    count: number;
    countdown?: boolean;
    sold: boolean;
    className?: string;
    cardClassName?: string;
}) {
    return (
        <div className={cn("flex gap-2 overflow-hidden", className)}>
            {Array.from({ length: count }, (_, index) => (
                <div key={index} className={cn("shrink-0", RAIL_ITEM)}>
                    <ProductCardSkeleton variant="compact" countdown={countdown} sold={sold} className={cardClassName} />
                </div>
            ))}
        </div>
    );
}

/**
 * A `ProductRail` that is still loading. Pass what is already known (`title`, `subtitle`, `icon`):
 * it shows at once, and only the cards are placeholders.
 */
export function ProductRailSkeleton({
    title,
    subtitle,
    icon,
    variant = "plain",
    count = 8,
    countdown = false,
    sold = false,
    className,
}: {
    title?: ReactNode;
    subtitle?: ReactNode;
    icon?: LucideIcon;
    variant?: "plain" | "boxed";
    count?: number;
    /** Rows some of its cards are known to carry (the tallest card sets the rail's height). */
    countdown?: boolean;
    sold?: boolean;
    className?: string;
}) {
    return (
        <div aria-hidden="true" className={cn(RAIL_SECTION, variant === "boxed" && RAIL_SECTION_BOXED, className)}>
            <div className="flex items-center gap-3">
                <SectionHeader
                    title={title ?? <SkeletonText widths={["w-36"]} />}
                    subtitle={subtitle}
                    icon={icon}
                    className="min-w-0 flex-1"
                />
                <SkeletonText className="shrink-0 text-body-sm" widths={["w-14"]} />
            </div>
            <RailCards count={count} countdown={countdown} sold={sold} />
        </div>
    );
}

/**
 * The deals band (`DealsRail`) while it loads: the band itself, its icon and the card frames. With
 * `href` the "see all" button is the real one; `countdown` is off for a band whose offers have no end.
 */
export function DealsRailSkeleton({
    title,
    href,
    count = 8,
    countdown = true,
    sold = false,
    className,
}: {
    title?: ReactNode;
    href?: string;
    count?: number;
    countdown?: boolean;
    sold?: boolean;
    className?: string;
}) {
    const t = useTranslations("bazaar.common");
    const bar = "bg-deal-foreground/30";
    return (
        <div className={cn(DEALS_BAND, className)}>
            <div className={DEALS_ROW}>
                <div className={DEALS_START}>
                    <BadgePercent aria-hidden="true" className="size-9 fill-deal-foreground/20" strokeWidth={1.6} />
                    <div className={DEALS_TITLE}>{title ?? <SkeletonText widths={["w-20"]} barClassName={bar} />}</div>
                    {countdown ? <CountdownSkeleton barClassName={bar} /> : null}
                    {href ? (
                        <ButtonLink href={href} variant="on-deal" size="sm" iconEnd={<ChevronForward className="size-3.5" />}>
                            {t("seeAll")}
                        </ButtonLink>
                    ) : (
                        <Skeleton className={cn("h-8 w-22 rounded-control", bar)} />
                    )}
                </div>
                <div aria-hidden="true" className="min-w-0 flex-1">
                    <RailCards count={count} sold={sold} className="gap-1" cardClassName="rounded-tile" />
                </div>
            </div>
        </div>
    );
}

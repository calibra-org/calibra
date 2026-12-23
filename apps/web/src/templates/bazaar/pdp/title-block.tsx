import { MessageSquareText, Star, BadgePercent } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { CardDeal } from "#/lib/client/card-product";
import { formatDecimal, formatNumber, localizeTextDigits } from "#/lib/format";
import type { CategoryCrumb } from "#/lib/page-models/product";
import type { ReviewStats } from "#/lib/product-detail";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { PDP_SECTIONS, splitFeature } from "../lib/pdp";
import { SampleLine } from "../product/sample-mark";
import { Countdown } from "../ui/countdown";
import { ChevronForward } from "../ui/layout";
import { SoldMeter } from "../ui/meter";
import { chipClasses, FOCUS_RING } from "../ui/styles";

/**
 * Brand and category links, the title (`<h1>`), and the meta chips: rating → reviews, review count,
 * and — on phones — the heart/share actions (`actions`) at the end of the brand row.
 */
export function TitleBlock({
    name,
    brand,
    category,
    stats,
    featured,
    sample,
    actions,
}: {
    name: string;
    brand: { name: string; href: string } | null;
    category: CategoryCrumb | null;
    stats: ReviewStats;
    featured: boolean;
    /** A new shop's sample product: says so under the title. */
    sample: boolean;
    actions?: ReactNode;
}) {
    const t = useTranslations("bazaar.pdp");
    const locale = useLocale();
    const average = stats.average;
    const averageText = average !== null ? formatDecimal(average, locale) : null;
    return (
        <div className="flex flex-col gap-2.5">
            <div className="flex min-h-10 items-center gap-2">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1 text-body-sm">
                    {brand ? (
                        <ShopLink
                            href={brand.href}
                            className={cn("rounded-control font-bold text-accent-ink hover:underline", FOCUS_RING)}
                        >
                            {brand.name}
                        </ShopLink>
                    ) : null}
                    {brand && category ? <ChevronForward className="size-3.5 text-border-strong" /> : null}
                    {category ? (
                        <ShopLink
                            href={category.href}
                            className={cn("rounded-control text-muted-foreground hover:text-accent-ink", FOCUS_RING)}
                        >
                            {category.name}
                        </ShopLink>
                    ) : null}
                    {featured ? (
                        <span className="ms-2 rounded-pill bg-accent-soft px-2 py-0.5 text-caption font-bold text-accent-ink">
                            {t("featured")}
                        </span>
                    ) : null}
                </div>
                {actions ? <div className="flex shrink-0 items-center lg:hidden">{actions}</div> : null}
            </div>
            <h1 className="text-title leading-8 font-bold text-foreground lg:text-headline lg:leading-9">
                <bdi>{name}</bdi>
            </h1>
            {sample ? <SampleLine /> : null}
            {stats.count > 0 && averageText ? (
                <div data-drag-scroll="" className="-mx-4 flex gap-2 overflow-x-auto px-4 scrollbar-none lg:mx-0 lg:px-0">
                    <a href={`#${PDP_SECTIONS.reviews}`} className={chipClasses({ className: "gap-1" })}>
                        <Star aria-hidden="true" className="size-3.5 fill-star text-star" />
                        <span className="font-bold">{averageText}</span>
                        <span className="text-muted-foreground">
                            {t("ratingsCount", { count: stats.count, formatted: formatNumber(stats.count, locale) })}
                        </span>
                    </a>
                    <a href={`#${PDP_SECTIONS.reviews}`} className={chipClasses()}>
                        <MessageSquareText aria-hidden="true" className="size-3.5 text-muted-foreground" />
                        {t("reviewsCount", { count: stats.count, formatted: formatNumber(stats.count, locale) })}
                        <ChevronForward className="size-3 text-muted-foreground" />
                    </a>
                </div>
            ) : null}
        </div>
    );
}

/**
 * The time-limited deal strip (on sale with an end date): "special offer" and the countdown on the
 * accent deal band. Full-bleed on phones. Whether the offer is live is the API's `on_sale` (the
 * caller renders the strip only then); the countdown runs on the browser's clock, so a cached page
 * never shows a stale remaining time, and the countdown drops out the moment the offer ends.
 */
export function DealStrip({
    endsAt,
    deal = null,
    className,
}: {
    endsAt: string;
    /** The live curated deal: its sold bar, the units left and the per-order limit ride on the strip. */
    deal?: Pick<CardDeal, "sold_percent" | "remaining" | "per_order_limit"> | null;
    className?: string;
}) {
    const t = useTranslations("bazaar.pdp");
    const tc = useTranslations("bazaar.common");
    const locale = useLocale();
    const notes = [
        deal?.remaining !== null && deal?.remaining !== undefined
            ? tc("dealRemaining", { count: formatNumber(deal.remaining, locale) })
            : null,
        deal?.per_order_limit ? tc("perOrderLimit", { count: formatNumber(deal.per_order_limit, locale) }) : null,
    ].filter((note): note is string => note !== null);
    return (
        <div
            className={cn(
                "-mx-4 flex flex-col gap-2 bg-linear-to-l from-deal to-deal-strong px-4 py-2.5 text-deal-foreground lg:mx-0 lg:rounded-tile rtl:bg-linear-to-r",
                className,
            )}
            data-testid="deal-strip"
        >
            <div className="flex min-h-7 items-center gap-2">
                <BadgePercent aria-hidden="true" className="size-5 fill-deal-foreground/25" />
                <span className="flex-1 text-body font-black">{t("specialOffer")}</span>
                <Countdown endsAt={endsAt} tone="onDeal" size="md" />
            </div>
            {deal?.sold_percent !== null && deal?.sold_percent !== undefined ? (
                <SoldMeter percent={deal.sold_percent} tone="onDeal" />
            ) : null}
            {notes.length > 0 ? (
                <p className="text-caption leading-5 font-medium opacity-95" data-testid="deal-notes">
                    {notes.join(" · ")}
                </p>
            ) : null}
        </div>
    );
}

/**
 * Key features as tiles — a horizontal scroller on phones, a 2-column grid on desktop — with "all
 * specifications" jumping to the specs section. Falls back to the short description.
 */
export function KeyFeatures({ features, summary, hasSpecs }: { features: string[]; summary: string; hasSpecs: boolean }) {
    const t = useTranslations("bazaar.pdp");
    const tp = useTranslations("product");
    const locale = useLocale();
    if (features.length === 0) {
        if (!summary) return null;
        return <p className="line-clamp-4 text-body leading-7 text-muted-foreground">{summary}</p>;
    }
    return (
        <section aria-labelledby="bz-key-features" className="flex flex-col gap-2.5">
            <h2 id="bz-key-features" className="text-body font-bold text-foreground">
                {tp("keyFeatures")}
            </h2>
            <ul
                data-drag-scroll=""
                className="-mx-4 flex gap-2 overflow-x-auto px-4 scrollbar-none lg:mx-0 lg:grid lg:grid-cols-2 lg:px-0"
            >
                {features.slice(0, 8).map((feature) => {
                    const { label, value } = splitFeature(feature);
                    return (
                        <li
                            key={feature}
                            className="flex w-36 shrink-0 flex-col justify-center gap-0.5 rounded-control bg-muted px-3 py-2 lg:w-auto"
                        >
                            {label ? <span className="truncate text-caption text-muted-foreground">{label}</span> : null}
                            <span className="line-clamp-2 text-body-sm font-bold text-foreground">
                                <bdi>{localizeTextDigits(value, locale)}</bdi>
                            </span>
                        </li>
                    );
                })}
            </ul>
            {hasSpecs ? (
                <a
                    href={`#${PDP_SECTIONS.specs}`}
                    className={cn(
                        "inline-flex items-center gap-1 self-start rounded-control py-1 text-body-sm font-bold text-accent-ink",
                        FOCUS_RING,
                    )}
                >
                    {t("seeAllSpecs")}
                    <ChevronForward className="size-3.5" />
                </a>
            ) : null}
        </section>
    );
}

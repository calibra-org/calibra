"use client";

import { MessageSquarePlus, MessagesSquare, PenLine } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import type { Review } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { type ReviewSort, type ReviewStats, sortReviews } from "#/lib/product-detail";
import { cn } from "#/templates/bazaar/lib/cn";

import { sharePercent } from "../lib/pdp";
import { Stars } from "../product/stars";
import { Button } from "../ui/button";
import { Chip } from "../ui/chip";
import { Dialog } from "../ui/dialog";
import { EmptyState } from "../ui/feedback";
import { ChevronForward } from "../ui/layout";
import { Rail } from "../ui/rail";
import { Sheet } from "../ui/sheet";
import { buttonClasses, FOCUS_RING } from "../ui/styles";

import { ReviewCard } from "./review-card";
import { ReviewForm } from "./review-form";

const PAGE = 10;
const SORTS: ReviewSort[] = ["newest", "helpful", "highest", "lowest"];

/** What the write-review entry needs (prefill for a signed-in shopper). */
export interface ReviewAuthor {
    productId: number;
    /** The product's path, for the phone's full-page form (`<href>/review`). */
    href: string;
    name: string | null;
    email: string | null;
    allowed: boolean;
}

/**
 * "Write a review": on phones a link to the full-page form (`/product/<slug>/review`), on desktop a
 * dialog with the same form. Hidden (with a note) when the shop closed reviews for the product.
 */
export function WriteReview({ author, block = false, className }: { author: ReviewAuthor; block?: boolean; className?: string }) {
    const t = useTranslations("reviews");
    const [open, setOpen] = useState(false);
    if (!author.allowed) return <p className={cn("text-body-sm text-muted-foreground", className)}>{t("disabled")}</p>;
    const icon = <PenLine aria-hidden="true" className="size-4.5" />;
    return (
        <>
            <Link
                href={`${author.href}/review`}
                className={buttonClasses({ variant: "outline", block, className: cn("lg:hidden", className) })}
            >
                {icon}
                {t("write")}
            </Link>
            <Dialog
                open={open}
                onOpenChange={setOpen}
                size="md"
                title={t("write")}
                trigger={
                    <button
                        type="button"
                        className={buttonClasses({ variant: "outline", block, className: cn("max-lg:hidden", className) })}
                    >
                        {icon}
                        {t("write")}
                    </button>
                }
            >
                <ReviewForm
                    productId={author.productId}
                    defaultName={author.name}
                    defaultEmail={author.email}
                    onDone={() => setOpen(false)}
                />
            </Dialog>
        </>
    );
}

/** Average, stars, count and the per-star distribution bars. */
export function ReviewSummary({ stats, author, className }: { stats: ReviewStats; author: ReviewAuthor; className?: string }) {
    const t = useTranslations("reviews");
    const tp = useTranslations("bazaar.pdp");
    const locale = useLocale();
    const average = stats.average ?? 0;
    const averageText = formatNumber(average.toFixed(1), locale);
    return (
        <div className={cn("flex flex-col gap-4", className)} data-testid="review-summary">
            {stats.count > 0 ? (
                <>
                    <div className="flex items-end gap-3">
                        <p className="text-display leading-none font-black text-foreground tabular-nums">
                            {averageText}
                            <span className="ms-1 text-body-sm font-medium text-muted-foreground">{tp("outOfFive")}</span>
                        </p>
                    </div>
                    <div className="flex flex-col gap-1">
                        <Stars rating={average} size="md" label={t("average", { rating: averageText })} />
                        <p className="text-body-sm text-muted-foreground">
                            {tp("basedOn", { count: stats.count, formatted: formatNumber(stats.count, locale) })}
                        </p>
                    </div>
                    <ul className="flex flex-col gap-1.5" aria-label={tp("distribution")}>
                        {stats.distribution.map((count, i) => {
                            const stars = 5 - i;
                            const percent = sharePercent(count, stats.count);
                            return (
                                <li
                                    key={stars}
                                    className="flex items-center gap-2 text-body-sm"
                                    aria-label={tp("distributionRow", { stars, count })}
                                >
                                    <span aria-hidden="true" className="w-3 text-muted-foreground tabular-nums">
                                        {formatNumber(stars, locale)}
                                    </span>
                                    <span aria-hidden="true" className="h-1.5 flex-1 overflow-hidden rounded-pill bg-muted">
                                        <span className="block h-full rounded-pill bg-star" style={{ width: `${percent}%` }} />
                                    </span>
                                    <span aria-hidden="true" className="w-8 text-end text-muted-foreground tabular-nums">
                                        {formatNumber(count, locale)}
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                </>
            ) : null}
            <div className="flex flex-col gap-2">
                <p className="text-body-sm text-muted-foreground">{tp("shareOpinion")}</p>
                <WriteReview author={author} block />
            </div>
        </div>
    );
}

/** The sortable full list with "show more" (10 at a time). */
function SortableReviews({ reviews, withProsCons }: { reviews: Review[]; withProsCons: number }) {
    const tp = useTranslations("bazaar.pdp");
    const locale = useLocale();
    const [sort, setSort] = useState<ReviewSort>("newest");
    const [onlyProsCons, setOnlyProsCons] = useState(false);
    const [shown, setShown] = useState(PAGE);
    const list = useMemo(() => {
        const filtered = onlyProsCons ? reviews.filter((r) => (r.pros?.length ?? 0) > 0 || (r.cons?.length ?? 0) > 0) : reviews;
        return sortReviews(filtered, sort);
    }, [reviews, sort, onlyProsCons]);
    return (
        <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 overflow-x-auto scrollbar-none" role="toolbar" aria-label={tp("sortBy")}>
                <span className="shrink-0 text-body-sm font-bold text-foreground">{tp("sortBy")}</span>
                {SORTS.map((value) => (
                    <Chip
                        key={value}
                        active={sort === value}
                        onClick={() => {
                            setSort(value);
                            setShown(PAGE);
                        }}
                    >
                        {tp(`sort.${value}`)}
                    </Chip>
                ))}
                {withProsCons > 0 ? (
                    <Chip active={onlyProsCons} onClick={() => setOnlyProsCons((v) => !v)}>
                        {tp("withProsCons", { formatted: formatNumber(withProsCons, locale) })}
                    </Chip>
                ) : null}
            </div>
            <ul className="flex flex-col divide-y divide-divider">
                {list.slice(0, shown).map((review) => (
                    <li key={review.id} className="py-4">
                        <ReviewCard review={review} />
                    </li>
                ))}
            </ul>
            {list.length > shown ? (
                <Button variant="outline" onClick={() => setShown((n) => n + PAGE)} className="self-center">
                    {tp("moreReviews", { formatted: formatNumber(list.length - shown, locale) })}
                </Button>
            ) : null}
        </div>
    );
}

/**
 * The reviews list. **Phones:** a horizontal scroller of review cards and "see all" → a full-screen
 * sheet with the sortable list. **Desktop:** the sortable list inline. Without reviews: an
 * invitation to write the first one.
 */
export function ReviewList({ reviews, stats, author }: { reviews: Review[]; stats: ReviewStats; author: ReviewAuthor }) {
    const t = useTranslations("reviews");
    const tp = useTranslations("bazaar.pdp");
    const locale = useLocale();
    const [all, setAll] = useState(false);
    if (reviews.length === 0) {
        return (
            <EmptyState
                compact
                icon={MessageSquarePlus}
                title={tp("noReviewsTitle")}
                body={author.allowed ? t("empty") : t("disabled")}
            />
        );
    }
    const preview = sortReviews(reviews, "newest").slice(0, 6);
    return (
        <>
            <div className="flex flex-col gap-3 lg:hidden">
                <Rail label={t("title")} itemClassName="w-[17rem]" arrows={false}>
                    {preview.map((review) => (
                        <ReviewCard
                            key={review.id}
                            review={review}
                            clamp
                            className="h-full min-h-44 rounded-tile border border-divider p-3"
                        />
                    ))}
                </Rail>
                <button
                    type="button"
                    onClick={() => setAll(true)}
                    className={cn(
                        "flex h-12 items-center gap-2 border-y border-divider text-body font-bold text-foreground",
                        FOCUS_RING,
                    )}
                >
                    <MessagesSquare aria-hidden="true" className="size-5 text-muted-foreground" />
                    <span className="flex-1 text-start">
                        {tp("allReviews", { formatted: formatNumber(stats.count, locale) })}
                    </span>
                    <ChevronForward className="size-4 text-muted-foreground" />
                </button>
                <Sheet open={all} onOpenChange={setAll} side="full" title={t("title")}>
                    <SortableReviews reviews={reviews} withProsCons={stats.withProsCons} />
                </Sheet>
            </div>
            <div className="hidden lg:block">
                <SortableReviews reviews={reviews} withProsCons={stats.withProsCons} />
            </div>
        </>
    );
}

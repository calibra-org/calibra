"use client";

import { MessageSquarePlus, MessagesSquare, PenLine } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";

import { usePdpViewer } from "#/lib/client/use-pdp-viewer";
import type { Review } from "#/lib/data";
import { formatDecimal, formatNumber } from "#/lib/format";
import { type ReviewSort, type ReviewStats, sortReviews } from "#/lib/product-detail";
import { reviewAnchor, reviewIdFromHash } from "#/lib/review-votes";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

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
import type { ReviewViewer } from "./review-votes";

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
    /** Whether the viewer is signed in (members vote on reviews; guests are sent to sign in). */
    signedIn: boolean;
    /** The viewer's customer id — their own review's thumbs are disabled. */
    customerId: number | null;
}

/**
 * The author info with the shopper's own part filled in from the page's viewer hole (the cached page
 * renders it as a guest; name, email and sign-in state stream in after).
 */
function useAuthor(author: ReviewAuthor): ReviewAuthor {
    const viewer = usePdpViewer(author.productId);
    return useMemo(
        () => ({ ...author, name: viewer.name, email: viewer.email, signedIn: viewer.signedIn, customerId: viewer.customerId }),
        [author, viewer],
    );
}

/** The vote context every review card needs, from the page's author info. */
function viewerOf(author: ReviewAuthor): ReviewViewer {
    return { productId: author.productId, signedIn: author.signedIn, customerId: author.customerId };
}

/**
 * The review a `#review-<id>` hash points at (sign-in sends a guest voter back there), read after
 * hydration — the server never sees the hash. On phones that review lives in the full-screen list,
 * so `onPhoneTarget` opens it.
 */
function useReviewTarget(onPhoneTarget: () => void): number | null {
    const [target, setTarget] = useState<number | null>(null);
    useEffect(() => {
        const read = () => {
            const id = reviewIdFromHash(window.location.hash);
            setTarget(id);
            if (id !== null && window.matchMedia("(max-width: 63.99rem)").matches) onPhoneTarget();
        };
        read();
        window.addEventListener("hashchange", read);
        return () => window.removeEventListener("hashchange", read);
    }, [onPhoneTarget]);
    return target;
}

/**
 * Scroll the targeted review into view once it is rendered. The same review can be in the DOM more
 * than once (phone scroller, phone sheet, desktop list — only one visible), so the visible copy wins.
 */
function useScrollToReview(target: number | null, rendered: boolean) {
    useEffect(() => {
        if (target === null || !rendered) return;
        const frame = requestAnimationFrame(() => {
            const copies = document.querySelectorAll<HTMLElement>(`[data-review-anchor="${reviewAnchor(target)}"]`);
            [...copies].find((element) => element.getClientRects().length > 0)?.scrollIntoView({ block: "center" });
        });
        return () => cancelAnimationFrame(frame);
    }, [target, rendered]);
}

/**
 * "Write a review": on phones a link to the full-page form (`/product/<slug>/review`), on desktop a
 * dialog with the same form. Hidden (with a note) when the shop closed reviews for the product.
 */
export function WriteReview({
    author: given,
    block = false,
    className,
}: {
    author: ReviewAuthor;
    block?: boolean;
    className?: string;
}) {
    const t = useTranslations("reviews");
    const author = useAuthor(given);
    const [open, setOpen] = useState(false);
    if (!author.allowed) return <p className={cn("text-body-sm text-muted-foreground", className)}>{t("disabled")}</p>;
    const icon = <PenLine aria-hidden="true" className="size-4.5" />;
    return (
        <>
            <ShopLink
                href={`${author.href}/review`}
                className={buttonClasses({ variant: "outline", block, className: cn("lg:hidden", className) })}
            >
                {icon}
                {t("write")}
            </ShopLink>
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
    const averageText = formatDecimal(average, locale);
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
                                <li key={stars} className="flex items-center gap-2 text-body-sm">
                                    <span className="sr-only">{tp("distributionRow", { stars, count })}</span>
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

/**
 * The sortable full list with "show more" (10 at a time). A `target` review (the one a guest voter
 * signs in to come back to) is always shown — the list grows to include it — and scrolled to.
 */
function SortableReviews({
    reviews,
    withProsCons,
    viewer,
    target,
}: {
    reviews: Review[];
    withProsCons: number;
    viewer: ReviewViewer;
    target: number | null;
}) {
    const tp = useTranslations("bazaar.pdp");
    const locale = useLocale();
    const [sort, setSort] = useState<ReviewSort>("newest");
    const [onlyProsCons, setOnlyProsCons] = useState(false);
    const [shown, setShown] = useState(PAGE);
    const list = useMemo(() => {
        const filtered = onlyProsCons ? reviews.filter((r) => (r.pros?.length ?? 0) > 0 || (r.cons?.length ?? 0) > 0) : reviews;
        return sortReviews(filtered, sort);
    }, [reviews, sort, onlyProsCons]);
    const targetIndex = target === null ? -1 : list.findIndex((review) => review.id === target);
    const visible = Math.max(shown, targetIndex + 1);
    useScrollToReview(target, targetIndex >= 0);
    return (
        <div className="flex flex-col gap-3">
            <div data-drag-scroll="" className="flex items-center gap-2 overflow-x-auto scrollbar-none">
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
                {list.slice(0, visible).map((review) => (
                    <li key={review.id} className="py-4">
                        <ReviewCard review={review} viewer={viewer} />
                    </li>
                ))}
            </ul>
            {list.length > visible ? (
                <Button variant="outline" onClick={() => setShown(visible + PAGE)} className="self-center">
                    {tp("moreReviews", { formatted: formatNumber(list.length - visible, locale) })}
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
export function ReviewList({ reviews, stats, author: given }: { reviews: Review[]; stats: ReviewStats; author: ReviewAuthor }) {
    const t = useTranslations("reviews");
    const author = useAuthor(given);
    const tp = useTranslations("bazaar.pdp");
    const locale = useLocale();
    const [all, setAll] = useState(false);
    const openAll = useCallback(() => setAll(true), []);
    const target = useReviewTarget(openAll);
    const viewer = viewerOf(author);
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
                            viewer={viewer}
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
                    <SortableReviews reviews={reviews} withProsCons={stats.withProsCons} viewer={viewer} target={target} />
                </Sheet>
            </div>
            <div className="hidden lg:block">
                <SortableReviews reviews={reviews} withProsCons={stats.withProsCons} viewer={viewer} target={target} />
            </div>
        </>
    );
}

import { cn } from "@raayti/shared";
import { MessageSquareText } from "lucide-react";
import type { Metadata } from "next";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";

import { PendingReviewControls, QuickReview } from "#/components/account/account-review-form";
import { AccountSkeleton } from "#/components/account/account-skeleton";
import { ItemThumb } from "#/components/account/order-card";
import { buttonClass } from "#/components/ui/button";
import { Badge, EmptyState, Stars, type Tone } from "#/components/ui/misc";
import { type AccountReview, getAwaitingReviews, getMyReviews } from "#/lib/account-data";
import { parsePage } from "#/lib/account-orders";
import { formatDate, formatNumber, localDigits } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";

const TABS = ["awaiting", "pending", "approved", "rejected"] as const;
type Tab = (typeof TABS)[number];
const STATUS_TONE: Record<AccountReview["status"], Tone> = { pending: "warning", approved: "success", rejected: "danger" };

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("myReviews");
    return { title: t("title"), robots: { index: false } };
}

function productHref(product: AccountReview["product"]): string | null {
    if (!product) return null;
    return routes.product.generate({ slug: product.id });
}

/**
 * "My reviews" (Digikala's «دیدگاه‌ها»): products from delivered orders still waiting for a review,
 * with a quick review form, and the shopper's own reviews by moderation status — editable and
 * deletable while pending.
 */
async function ReviewsPageContent({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ tab?: string; page?: string }>;
}) {
    const [{ locale }, query] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const tab: Tab = (TABS as readonly string[]).includes(query.tab ?? "") ? (query.tab as Tab) : "awaiting";
    const page = parsePage(query.page);
    const [t, tcat, activeLocale, awaiting, reviews] = await Promise.all([
        getTranslations("myReviews"),
        getTranslations("catalog"),
        getLocale(),
        getAwaitingReviews().catch(() => []),
        tab === "awaiting" ? Promise.resolve(null) : getMyReviews(tab, page),
    ]);

    return (
        <section className="rounded-xl border border-border bg-surface p-4 sm:p-6">
            <h1 className="mb-4 text-xl font-extrabold text-foreground">{t("title")}</h1>
            <nav aria-label={t("title")} className="scrollbar-none -mx-4 mb-5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
                <ul className="flex min-w-max gap-1 border-b border-border">
                    {TABS.map((key) => (
                        <li key={key}>
                            <Link
                                href={routes.account.reviews.generate(undefined, { tab: key })}
                                aria-current={key === tab ? "page" : undefined}
                                className={cn(
                                    "relative flex items-center gap-2 px-3 pt-2 pb-3 text-sm font-semibold",
                                    key === tab ? "text-accent-ink" : "text-muted-foreground hover:text-foreground",
                                )}
                            >
                                {t(`tabs.${key}`)}
                                {key === "awaiting" ? (
                                    <span className="inline-grid h-5 min-w-6 place-items-center rounded-md bg-muted px-1.5 text-xs font-bold tabular-nums">
                                        {formatNumber(awaiting.length, activeLocale)}
                                    </span>
                                ) : null}
                                <span
                                    aria-hidden="true"
                                    className={cn(
                                        "absolute inset-x-2 -bottom-px h-0.5 rounded-full",
                                        key === tab ? "bg-accent" : "bg-transparent",
                                    )}
                                />
                            </Link>
                        </li>
                    ))}
                </ul>
            </nav>

            {tab === "awaiting" ? (
                awaiting.length === 0 ? (
                    <EmptyState icon={<MessageSquareText aria-hidden="true" className="size-8" />} title={t("emptyAwaiting")} />
                ) : (
                    <ul className="space-y-3">
                        {awaiting.map((row) => (
                            <li
                                key={row.product.id}
                                className="flex flex-wrap items-center gap-3 rounded-xl border border-border p-4"
                            >
                                <ItemThumb src={row.product.image_url} alt={row.product.name} />
                                <div className="min-w-0 flex-1">
                                    <Link
                                        href={routes.product.generate({ slug: row.product.id })}
                                        className="font-semibold text-foreground hover:text-accent-ink"
                                    >
                                        {row.product.name}
                                    </Link>
                                    <p className="text-xs text-muted-foreground">
                                        {t("fromOrder", { number: localDigits(row.order_number, activeLocale) })}
                                        {row.delivered_at
                                            ? ` · ${t("deliveredOn", { date: formatDate(row.delivered_at, activeLocale) })}`
                                            : ""}
                                    </p>
                                </div>
                                <QuickReview productId={row.product.id} />
                            </li>
                        ))}
                    </ul>
                )
            ) : !reviews || reviews.data.length === 0 ? (
                <EmptyState icon={<MessageSquareText aria-hidden="true" className="size-8" />} title={t(`empty.${tab}`)} />
            ) : (
                <ul className="space-y-3">
                    {reviews.data.map((review) => {
                        const href = productHref(review.product);
                        return (
                            <li key={review.id} className="rounded-xl border border-border p-4">
                                <div className="flex gap-3">
                                    <ItemThumb src={review.product?.image_url ?? null} alt={review.product?.name ?? ""} />
                                    <div className="min-w-0 flex-1 space-y-1">
                                        {href ? (
                                            <Link href={href} className="font-semibold text-foreground hover:text-accent-ink">
                                                {review.product?.name}
                                            </Link>
                                        ) : null}
                                        <div className="flex flex-wrap items-center gap-2">
                                            <Stars rating={review.rating} size={14} />
                                            <Badge tone={STATUS_TONE[review.status]}>{t(`status.${review.status}`)}</Badge>
                                            {review.verified ? <Badge tone="info">{t("verified")}</Badge> : null}
                                            <span className="text-xs text-muted-foreground">
                                                {formatDate(review.created_at, activeLocale)}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                                {review.title ? <p className="mt-3 font-bold text-foreground">{review.title}</p> : null}
                                <p className="mt-1 text-sm leading-7 whitespace-pre-line text-foreground">{review.body}</p>
                                {review.pros.length > 0 || review.cons.length > 0 ? (
                                    <div className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
                                        <ul className="space-y-0.5">
                                            {review.pros.map((p) => (
                                                <li key={p} className="text-success-ink">
                                                    + {p}
                                                </li>
                                            ))}
                                        </ul>
                                        <ul className="space-y-0.5">
                                            {review.cons.map((c) => (
                                                <li key={c} className="text-danger-ink">
                                                    − {c}
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                ) : null}
                                {review.reply ? (
                                    <div className="mt-3 rounded-lg bg-muted p-3 text-sm">
                                        <p className="mb-1 text-xs font-bold text-muted-foreground">{t("shopReply")}</p>
                                        <p className="leading-7 text-foreground">{review.reply.body}</p>
                                    </div>
                                ) : null}
                                {review.editable ? (
                                    <PendingReviewControls
                                        reviewId={review.id}
                                        initial={{
                                            rating: review.rating,
                                            title: review.title ?? "",
                                            body: review.body,
                                            pros: review.pros,
                                            cons: review.cons,
                                            recommended: review.recommended,
                                        }}
                                    />
                                ) : null}
                            </li>
                        );
                    })}
                </ul>
            )}
            {reviews && reviews.meta.lastPage > 1 ? (
                <div className="mt-5 flex justify-center gap-3">
                    {page > 1 ? (
                        <Link
                            href={routes.account.reviews.generate(undefined, { tab: tab, page: page - 1 })}
                            className={buttonClass("outline", "sm")}
                        >
                            {tcat("previous")}
                        </Link>
                    ) : null}
                    {page < reviews.meta.lastPage ? (
                        <Link
                            href={routes.account.reviews.generate(undefined, { tab: tab, page: page + 1 })}
                            className={buttonClass("outline", "sm")}
                        >
                            {tcat("next")}
                        </Link>
                    ) : null}
                </div>
            ) : null}
        </section>
    );
}

/** The personal content streams in under the account rail (signed-in only; a guest goes to the sign-in). */
export default function ReviewsPage(props: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ tab?: string; page?: string }>;
}) {
    return (
        <ShopperHole returnTo={routes.account.reviews.generate()} fallback={<AccountSkeleton />}>
            {() => <ReviewsPageContent {...props} />}
        </ShopperHole>
    );
}

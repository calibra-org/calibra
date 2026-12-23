import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { getAwaitingReviews, getMyReviews } from "#/lib/account-data";
import { parsePage } from "#/lib/account-orders";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";
import { ReviewsSkeleton } from "#/templates/bazaar/account/skeleton";
import { rowsHint } from "#/templates/bazaar/cart/count-hint";
import { RememberCount } from "#/templates/bazaar/cart/count-hint-mark";
import { AccountReviewsView, REVIEW_TABS, type ReviewTab } from "#/templates/bazaar/views/account-reviews";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("myReviews");
    return { title: t("title"), robots: { index: false } };
}

/** `/account/reviews` (bazaar): waiting for a review + my reviews by moderation status. */
async function ReviewsPageContent({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ tab?: string; page?: string }>;
}) {
    const [{ locale }, query] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const tab: ReviewTab = (REVIEW_TABS as readonly string[]).includes(query.tab ?? "") ? (query.tab as ReviewTab) : "awaiting";
    const page = parsePage(query.page);
    const [awaiting, reviews] = await Promise.all([
        getAwaitingReviews().catch(() => []),
        tab === "awaiting" ? Promise.resolve(null) : getMyReviews(tab, page),
    ]);
    return (
        <>
            <RememberCount hint={rowsHint("reviews")} count={awaiting.length} />
            <AccountReviewsView tab={tab} page={page} awaiting={awaiting} reviews={reviews} />
        </>
    );
}

/** The personal content streams into the cached account frame (signed-in only; a guest goes to the sign-in). */
export default function ReviewsPage(props: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ tab?: string; page?: string }>;
}) {
    return (
        <ShopperHole returnTo={routes.account.reviews.generate()} fallback={<ReviewsSkeleton />}>
            {() => <ReviewsPageContent {...props} />}
        </ShopperHole>
    );
}

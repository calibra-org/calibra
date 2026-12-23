import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { getReturns } from "#/lib/account-data";
import { parsePage } from "#/lib/account-orders";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";
import { ReturnsSkeleton } from "#/templates/bazaar/account/skeleton";
import { rowsHint } from "#/templates/bazaar/cart/count-hint";
import { RememberCount } from "#/templates/bazaar/cart/count-hint-mark";
import { AccountReturnsView } from "#/templates/bazaar/views/account-returns";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("returns");
    return { title: t("title"), robots: { index: false } };
}

/** `/account/returns` (bazaar): the shopper's return requests. */
async function ReturnsPageContent({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ page?: string }>;
}) {
    const [{ locale }, query] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const page = parsePage(query.page);
    const returns = await getReturns(page);
    return (
        <>
            <RememberCount hint={rowsHint("returns")} count={returns.data.length} />
            <AccountReturnsView page={page} returns={returns} />
        </>
    );
}

/** The personal content streams into the cached account frame (signed-in only; a guest goes to the sign-in). */
export default function ReturnsPage(props: { params: Promise<{ locale: string }>; searchParams: Promise<{ page?: string }> }) {
    return (
        <ShopperHole returnTo={routes.account.returns.generate()} fallback={<ReturnsSkeleton />}>
            {() => <ReturnsPageContent {...props} />}
        </ShopperHole>
    );
}

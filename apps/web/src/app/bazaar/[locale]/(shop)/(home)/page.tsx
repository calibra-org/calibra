import { setRequestLocale } from "next-intl/server";

import { toCardProduct } from "#/lib/client/card-product";
import { soonestSaleEnd } from "#/lib/client/countdown";
import { productRail } from "#/lib/data";
import { onlyLiveDeals } from "#/templates/bazaar/lib/product";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { HomeView } from "#/templates/bazaar/views/home";

/** `/` (bazaar): the storefront home. */
export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [shell, deals, popular, newest] = await Promise.all([
        getBazaarShell(),
        productRail({ on_sale: true, limit: 16 }),
        productRail({ sort: "popularity", limit: 12 }),
        productRail({ sort: "newest", limit: 12 }),
    ]);
    /** One clock reading per request: every countdown on the page renders the same server time. */
    // oxlint-disable-next-line react/purity -- a server component renders once per request; the countdowns need the server's time to render without a placeholder
    const now = Date.now();
    const live = onlyLiveDeals(deals);
    return (
        <HomeView
            data={{
                tree: shell.tree,
                deals: live.map(toCardProduct),
                dealsEndAt: soonestSaleEnd(live, now),
                popular: popular.map(toCardProduct),
                newest: newest.map(toCardProduct),
                now,
            }}
        />
    );
}

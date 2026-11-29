import { setRequestLocale } from "next-intl/server";

import { loadHomeCategories, loadHomeRails, loadHomeTop } from "#/templates/bazaar/home/load-home";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { HomeView } from "#/templates/bazaar/views/home";

/**
 * `/` (bazaar): the storefront home. The hero + deals are awaited; the category blocks and lower
 * rails start loading in parallel and stream into the view's `<Suspense>` boundaries.
 */
export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    /** One clock reading per request: every countdown on the page renders the same server time. */
    // oxlint-disable-next-line react/purity -- a server component renders once per request; the countdowns need the server's time to render without a placeholder
    const now = Date.now();
    const shell = await getBazaarShell();
    const categories = loadHomeCategories(shell.tree);
    const rails = loadHomeRails();
    const top = await loadHomeTop(now);
    return <HomeView data={{ brand: shell.brand, tree: shell.tree, top, categories, rails, now }} />;
}

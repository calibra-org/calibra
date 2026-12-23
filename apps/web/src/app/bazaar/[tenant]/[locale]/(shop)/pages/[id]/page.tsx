import { refKey } from "@raayti/links";
import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { resolveDesign } from "#/composer/runtime/resolve-design";
import type { ResolvedDesign } from "#/composer/runtime/types";
import { PageBoundary } from "#/lib/client/page-boundary";
import { loadContentPage, pageIdParam, seoPageOf } from "#/lib/content-page/load";
import { pageMetadata } from "#/lib/content-page/seo";
import { getShopOrigin } from "#/lib/data";
import { getBazaarShell, type ShellData } from "#/templates/bazaar/shell/load-shell";
import { ContentPageView, contentExcerpt } from "#/templates/bazaar/views/content-page";
import { ContentPageSkeleton } from "#/templates/bazaar/views/content-page-skeleton";

type Params = Promise<{ locale: string; id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { locale, id } = await params;
    const pageId = pageIdParam(id);
    if (pageId === null) return {};
    const design = await resolveDesign("bazaar");
    const page = await loadContentPage(pageId, design.edit);
    if (!page) return {};
    const [baseUrl, shell] = await Promise.all([getShopOrigin(), getBazaarShell()]);
    const image = (page.ogImageId ? page.refs.media[String(page.ogImageId)]?.url : null) ?? shell.brand.logoUrl;
    return pageMetadata({ page: seoPageOf(page), locale, excerpt: contentExcerpt(page, locale), baseUrl, image });
}

/**
 * `/pages/{slug}` (bazaar), reached through the proxy's rewrite to the page id (docs/pages.md §7.1):
 * a merchant's content page, its body composed in the Composer. Shoppers get the live version from
 * the cached loader; the editor's canvas frame the draft (or a version preview). An id that names no
 * page answers 404 before anything streams, so the status is right; a page that is not live (a race
 * with a hide: the proxy only rewrites live ids) renders the 404 in place. The shell and the design
 * are the chrome's own, already read, so only the page itself can leave its placeholder on screen.
 */
export default async function ContentPageRoute({ params }: { params: Params }) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    const pageId = pageIdParam(id);
    if (pageId === null) notFound();
    const [shell, design] = await Promise.all([getBazaarShell(), resolveDesign("bazaar")]);
    return (
        <PageBoundary fallback={<ContentPageSkeleton page={design.refs.links[refKey("shop_page", pageId)] ?? null} />}>
            <ContentPageBody id={pageId} design={design} shell={shell} locale={locale} />
        </PageBoundary>
    );
}

async function ContentPageBody({
    id,
    design,
    shell,
    locale,
}: {
    id: number;
    design: ResolvedDesign;
    shell: ShellData;
    locale: string;
}) {
    const [page, baseUrl] = await Promise.all([loadContentPage(id, design.edit), getShopOrigin()]);
    if (!page) notFound();
    return <ContentPageView page={page} design={design} shell={shell} locale={locale} baseUrl={baseUrl} />;
}

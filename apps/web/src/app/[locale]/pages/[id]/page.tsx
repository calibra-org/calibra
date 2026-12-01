import { faqEntries, pageExcerpt } from "@calibra/composer";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { ContentSections } from "#/components/content-page/sections";
import { JsonLd } from "#/components/seo/json-ld";
import { Breadcrumbs } from "#/components/ui/breadcrumbs";
import { loadContentPage, pageIdParam, seoPageOf } from "#/lib/content-page/load";
import { contentLocale, pageMetadata, pageStructuredData, pageTitleIn } from "#/lib/content-page/seo";
import { getShopOrigin } from "#/lib/data";
import { requireTenant } from "#/lib/tenant/current-tenant";

type Params = Promise<{ locale: string; id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { locale, id } = await params;
    const pageId = pageIdParam(id);
    const page = pageId === null ? null : await loadContentPage(pageId, null);
    if (!page) return {};
    const seo = seoPageOf(page);
    const [baseUrl, tenant] = await Promise.all([getShopOrigin(), requireTenant()]);
    const image = (page.ogImageId ? page.refs.media[String(page.ogImageId)]?.url : null) ?? tenant.branding.logoUrl ?? null;
    return pageMetadata({ page: seo, locale, excerpt: pageExcerpt(page.document, contentLocale(seo, locale)), baseUrl, image });
}

/**
 * `/pages/{slug}` on the default template (the proxy rewrites the slug to the id): a content page
 * made on the bazaar template keeps rendering after the shop moves to this one (docs/pages.md §1.1).
 * Only the live version: this template has no Composer editor.
 */
export default async function ContentPageRoute({ params }: { params: Params }) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    const pageId = pageIdParam(id);
    if (pageId === null) notFound();
    const [page, baseUrl, tenant, t] = await Promise.all([
        loadContentPage(pageId, null),
        getShopOrigin(),
        requireTenant(),
        getTranslations("common"),
    ]);
    if (!page) notFound();
    const seo = seoPageOf(page);
    const shown = contentLocale(seo, locale);
    const fallback = shown !== locale;
    const jsonLd = pageStructuredData({
        page: seo,
        locale,
        baseUrl,
        shopName: tenant.branding.name,
        homeLabel: t("home"),
        faq: faqEntries(page.document, shown),
        contact: null,
    });
    return (
        <article className="flex flex-col gap-6" lang={fallback ? "fa" : undefined} dir={fallback ? "rtl" : undefined}>
            {jsonLd.map((data, index) => (
                <JsonLd key={index} data={data} />
            ))}
            <Breadcrumbs items={[{ label: pageTitleIn(seo, shown) }]} />
            <ContentSections
                sections={page.document.page.zones.main ?? []}
                shell={{ locale: shown, refs: page.refs, title: page.title, publishedAt: page.publishedAt }}
            />
        </article>
    );
}

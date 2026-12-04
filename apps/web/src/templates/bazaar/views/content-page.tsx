import { CONTENT_PAGE, faqEntries, mergeRefs, pageExcerpt, withPageComposition } from "@raayti/composer";
import { useTranslations } from "next-intl";

import { JsonLd } from "#/components/seo/json-ld";
import { draftClock } from "#/composer/runtime/clock";
import { Zone } from "#/composer/runtime/render-zone";
import type { ResolvedDesign } from "#/composer/runtime/types";
import { type ContentPage, seoPageOf } from "#/lib/content-page/load";
import { contentLocale, pageStructuredData, pageTitleIn } from "#/lib/content-page/seo";

import type { ContentContext } from "../composer/content/context";
import { BAZAAR_KIT } from "../composer/kit";
import { CONTENT_RENDERERS } from "../composer/registry";
import { siteContact } from "../lib/content-page";
import type { ShellData } from "../shell/load-shell";
import { Breadcrumbs } from "../ui/layout";

/** How many leading sections are awaited before the first HTML is sent (the heading and the first text). */
const CONTENT_EAGER_SECTIONS = 3;

/** The page's view of the design: its body shown as the content page, its refs joined with the design's. */
export function contentDesign(design: ResolvedDesign, page: ContentPage): ResolvedDesign {
    return {
        ...design,
        document: withPageComposition(design.document, page.document.page),
        refs: mergeRefs(design.refs, page.refs),
    };
}

/**
 * A merchant's content page (About, FAQ, the policies, landing pages): breadcrumbs, then its `main`
 * zone on `shop-grid` (a full-width image banner can still run edge to edge), then the site footer
 * from the layout. An English URL of a page with no English shows the Persian content in a
 * `lang="fa" dir="rtl"` region inside the English chrome. JSON-LD: breadcrumbs, FAQ and contact.
 */
export function ContentPageView({
    page,
    design,
    shell,
    locale,
    baseUrl,
}: {
    page: ContentPage;
    design: ResolvedDesign;
    shell: ShellData;
    locale: string;
    baseUrl: string | null;
}) {
    const t = useTranslations("bazaar.common");
    const seoPage = seoPageOf(page);
    const shown = contentLocale(seoPage, locale);
    const fallback = shown !== locale;
    const view = contentDesign(design, page);
    const site = siteContact(design.document, shown);
    const context: ContentContext = {
        page: CONTENT_PAGE,
        locale: shown,
        now: draftClock(design.edit),
        refs: view.refs,
        edit: design.edit,
        shell: {
            brand: shell.brand,
            tree: shell.tree,
            recsActive: shell.recsActive,
            page: {
                title: page.title,
                publishedAt: page.publishedAt,
                contentLocale: shown,
                businessAddress: page.businessAddress,
                site,
            },
        },
    };
    const sections = page.document.page.zones.main ?? [];
    const hasContact = sections.some((section) => section.type === "bazaar.contact_details" && !section.hidden?.desktop);
    const jsonLd = pageStructuredData({
        page: seoPage,
        locale,
        baseUrl,
        shopName: shell.brand.name,
        homeLabel: t("home"),
        faq: faqEntries(page.document, shown),
        preset: page.preset,
        contact: hasContact
            ? {
                  phones: site.contact?.phones.map((phone) => phone.href.replace(/^tel:/, "")) ?? [],
                  email: site.contact?.email?.display ?? null,
              }
            : null,
    });
    return (
        <div
            className="shop-grid gap-y-5 pb-6 lg:gap-y-8 lg:pb-12"
            lang={fallback ? "fa" : undefined}
            dir={fallback ? "rtl" : undefined}
        >
            {design.edit ? null : jsonLd.map((data, index) => <JsonLd key={index} data={data} />)}
            <Breadcrumbs items={[{ label: pageTitleIn(seoPage, shown) }]} className="-mb-2 lg:-mb-4" />
            <Zone
                page={CONTENT_PAGE}
                zone="main"
                design={view}
                context={context}
                renderers={CONTENT_RENDERERS}
                kit={BAZAAR_KIT}
                eager={CONTENT_EAGER_SECTIONS}
            />
        </div>
    );
}

/** The meta description of a page without one: the first words of its content. */
export function contentExcerpt(page: ContentPage, locale: string): string {
    return pageExcerpt(page.document, contentLocale(seoPageOf(page), locale));
}

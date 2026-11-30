import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { resolveDesign } from "#/composer/runtime/resolve-design";
import { toCardProduct } from "#/lib/client/card-product";
import { getRecentlyViewed } from "#/lib/data";
import { redirect } from "#/lib/i18n/navigation";
import { loadProductPage, resolveProduct } from "#/lib/page-models/product";
import { loadShippingEstimate } from "#/lib/page-models/shipping-estimate";
import { htmlToText } from "#/lib/sanitize-html";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { ProductView } from "#/templates/bazaar/views/product";

type Params = Promise<{ locale: string; slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { slug } = await params;
    const resolved = await resolveProduct(decodeURIComponent(slug));
    if (!resolved) return {};
    const { product } = resolved;
    const description = htmlToText(product.short_description || product.description).slice(0, 160);
    const image = product.images?.[0]?.url ?? product.featured_image_url ?? undefined;
    return {
        title: product.name ?? undefined,
        description: description || undefined,
        openGraph: {
            title: product.name ?? undefined,
            description: description || undefined,
            images: image ? [{ url: image }] : undefined,
            type: "website",
        },
        alternates: { canonical: product.slug ? `/product/${encodeURIComponent(product.slug)}` : undefined },
    };
}

/**
 * `/product/[slug]` (bazaar): slug or numeric id (redirects to the localized slug) → the product page,
 * its blocks below the buy box from the shop's Composer design (draft in the editor's frame).
 */
export default async function ProductPage({ params }: { params: Params }) {
    const { locale, slug } = await params;
    setRequestLocale(locale);
    const resolved = await resolveProduct(decodeURIComponent(slug));
    if (!resolved) notFound();
    if (resolved.redirectTo) redirect({ href: resolved.redirectTo, locale });
    const { product } = resolved;
    const [model, shell, estimate, recent, design] = await Promise.all([
        loadProductPage(product),
        getBazaarShell(),
        product.virtual || product.downloadable ? Promise.resolve(null) : loadShippingEstimate(product.effective_price ?? 0),
        getRecentlyViewed(13),
        resolveDesign("bazaar"),
    ]);
    /** One clock reading per request so the deal countdown renders real time on the server. */
    // oxlint-disable-next-line react/purity -- a server component renders once per request; the countdown needs the server's time to render without a placeholder
    const now = Date.now();
    return (
        <ProductView
            design={design}
            data={{
                model,
                tree: shell.tree,
                deliverTo: shell.deliverTo,
                estimate,
                related: model.related.map(toCardProduct),
                moreFromBrand: model.moreFromBrand.map(toCardProduct),
                recent: model.viewer.signedIn ? recent.map((row) => toCardProduct(row.product)) : null,
                now,
            }}
        />
    );
}

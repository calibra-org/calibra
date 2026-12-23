import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { resolveDesign } from "#/composer/runtime/resolve-design";
import { toCardProduct } from "#/lib/client/card-product";
import { PageBoundary } from "#/lib/client/page-boundary";
import type { ProductDetail } from "#/lib/data";
import { redirect } from "#/lib/i18n/navigation";
import { loadProductPage, resolveProduct } from "#/lib/page-models/product";
import { productRobots } from "#/lib/product-seo";
import { encodedHref, routes } from "#/lib/routes";
import { htmlToText } from "#/lib/sanitize-html";
import { PdpViewerHole } from "#/templates/bazaar/pdp/viewer-hole";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { ProductView } from "#/templates/bazaar/views/product";
import { ProductSkeleton } from "#/templates/bazaar/views/product-skeleton";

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
        robots: productRobots(product),
        openGraph: {
            title: product.name ?? undefined,
            description: description || undefined,
            images: image ? [{ url: image }] : undefined,
            type: "website",
        },
        alternates: { canonical: product.slug ? encodedHref(routes.product.generate({ slug: product.slug })) : undefined },
    };
}

/**
 * `/product/[slug]` (bazaar): slug or numeric id (redirects to the localized slug) → the product page,
 * its blocks below the buy box from the shop's Composer design (draft in the editor's frame).
 *
 * The page is PUBLIC and cached per shop and URL. The shopper's parts are holes: the viewer (alerts,
 * review votes, form prefill) streams in through `PdpViewerHole`, the shipping row through
 * `ServiceRows`, and the recently viewed rail loads in the browser.
 *
 * The product itself is read before the boundary, so an unknown one answers a real 404, and the
 * skeleton a click shows is already drawn from it.
 */
export default async function ProductPage({ params }: { params: Params }) {
    const { locale, slug } = await params;
    setRequestLocale(locale);
    const resolved = await resolveProduct(decodeURIComponent(slug));
    if (!resolved) notFound();
    if (resolved.redirectTo) redirect({ href: resolved.redirectTo, locale });
    const { product } = resolved;
    return (
        <>
            <PageBoundary fallback={<ProductSkeleton product={product} />}>
                <ProductContent product={product} />
            </PageBoundary>
            <Suspense fallback={null}>
                <PdpViewerHole productId={product.id} />
            </Suspense>
        </>
    );
}

async function ProductContent({ product }: { product: ProductDetail }) {
    const [model, shell, design] = await Promise.all([
        loadProductPage(product, { reviews: "public" }),
        getBazaarShell(),
        resolveDesign("bazaar"),
    ]);
    return (
        <ProductView
            design={design}
            data={{
                model,
                tree: shell.tree,
                related: model.related.map(toCardProduct),
                moreFromBrand: model.moreFromBrand.map(toCardProduct),
                alsoViewed: model.alsoViewed.map(toCardProduct),
                goesWith: model.goesWith.map(toCardProduct),
            }}
        />
    );
}

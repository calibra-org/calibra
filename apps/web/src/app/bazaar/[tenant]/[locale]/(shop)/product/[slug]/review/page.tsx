import type { Metadata } from "next";
import { setRequestLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { redirect } from "#/lib/i18n/navigation";
import { resolveProduct } from "#/lib/page-models/product";
import { productImageSrc } from "#/lib/product-image";
import { encodedHref, routes } from "#/lib/routes";
import { ProductReviewView } from "#/templates/bazaar/views/product-review";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
    const [{ slug }, t] = await Promise.all([params, getTranslations("reviews")]);
    const resolved = await resolveProduct(decodeURIComponent(slug));
    return {
        title: resolved?.product.name ? t("writeTitle", { product: resolved.product.name }) : undefined,
        robots: { index: false },
    };
}

/**
 * `/product/[slug]/review` (bazaar): the full-page review form phones open from the product page.
 * Cached with the product; the form's name and email prefill streams in from the viewer hole.
 */
export default async function ReviewPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
    const { locale, slug } = await params;
    setRequestLocale(locale);
    const resolved = await resolveProduct(decodeURIComponent(slug));
    if (!resolved) notFound();
    if (resolved.redirectTo && resolved.product.slug)
        redirect({ href: encodedHref(routes.productReview.generate({ slug: resolved.product.slug })), locale });
    const { product } = resolved;
    return (
        <ProductReviewView
            data={{
                productId: product.id,
                name: product.name ?? "",
                href: routes.product.generate({ slug: product.slug ?? String(product.id) }),
                image: product.images?.[0]?.url ?? productImageSrc(product),
                allowed: product.reviews_allowed,
            }}
        />
    );
}

import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { getMe } from "#/lib/data";
import { redirect } from "#/lib/i18n/navigation";
import { resolveProduct } from "#/lib/page-models/product";
import { productImageSrc } from "#/lib/product-image";
import { ProductReviewView } from "#/templates/bazaar/views/product-review";

export const metadata: Metadata = { robots: { index: false } };

/** `/product/[slug]/review` (bazaar): the full-page review form phones open from the product page. */
export default async function ReviewPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
    const { locale, slug } = await params;
    setRequestLocale(locale);
    const resolved = await resolveProduct(decodeURIComponent(slug));
    if (!resolved) notFound();
    if (resolved.redirectTo) redirect({ href: `${resolved.redirectTo}/review`, locale });
    const { product } = resolved;
    const me = await getMe();
    return (
        <ProductReviewView
            data={{
                productId: product.id,
                name: product.name ?? "",
                href: `/product/${encodeURIComponent(product.slug ?? String(product.id))}`,
                image: product.images?.[0]?.url ?? productImageSrc(product),
                allowed: product.reviews_allowed,
                viewer: {
                    name: [me?.customer?.first_name, me?.customer?.last_name].filter(Boolean).join(" ") || null,
                    email: me?.user.email ?? null,
                },
            }}
        />
    );
}

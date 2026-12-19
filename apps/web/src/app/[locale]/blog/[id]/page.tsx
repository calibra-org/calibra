import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { DefaultPostView } from "#/components/blog/blog-views";
import { postIdParam } from "#/lib/blog/params";
import { postImages, postMetadata } from "#/lib/blog/seo";
import { getPostProducts, getPublishedPost, getShopOrigin } from "#/lib/data";
import { requireTenant } from "#/lib/tenant/current-tenant";

type Params = Promise<{ locale: string; id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { locale, id } = await params;
    const postId = postIdParam(id);
    const post = postId === null ? null : await getPublishedPost(postId);
    if (!post) return {};
    const [baseUrl, tenant] = await Promise.all([getShopOrigin(), requireTenant()]);
    return postMetadata({
        post,
        locale,
        baseUrl,
        image: postImages(post, tenant.branding.logoUrl ?? null)[0] ?? null,
        shopName: tenant.branding.name,
    });
}

/** `/blog/{slug}` on the default template (the proxy rewrites the slug to the id): a live post. */
export default async function PostPage({ params }: { params: Params }) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    const postId = postIdParam(id);
    if (postId === null) notFound();
    const [post, baseUrl, tenant] = await Promise.all([getPublishedPost(postId), getShopOrigin(), requireTenant()]);
    if (!post) notFound();
    const products = await getPostProducts(post.document, post.refs);
    return (
        <DefaultPostView
            post={post}
            products={products}
            baseUrl={baseUrl}
            shopName={tenant.branding.name}
            shopLogo={tenant.branding.logoUrl ?? null}
        />
    );
}

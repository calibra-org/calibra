import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";

import { DefaultPostView } from "#/components/blog/blog-views";
import { Notice } from "#/components/ui/misc";
import { postIdParam } from "#/lib/blog/params";
import { getPostPreview, getPostProducts, getShopOrigin } from "#/lib/data";
import { requireTenant } from "#/lib/tenant/current-tenant";

type Params = Promise<{ locale: string; id: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ params, searchParams }: { params: Params; searchParams: Search }): Promise<Metadata> {
    const [{ id }, query, t] = await Promise.all([params, searchParams, getTranslations("Blog.preview")]);
    const postId = postIdParam(id);
    const post =
        postId === null ? null : await getPostPreview(postId, typeof query.t === "string" ? query.t : null).catch(() => null);
    return {
        title: post ? t("titleOf", { title: post.title }) : t("title"),
        robots: { index: false, follow: false },
        referrer: "no-referrer",
    };
}

/**
 * `/blog/_preview/{id}?t=…` on the default template: the admin's draft preview, read with the token
 * (never cached). An invalid or expired token shows a notice. The proxy renders
 * the public `/blog/_preview/{id}` from this folder.
 */
export default async function PostPreviewPage({ params, searchParams }: { params: Params; searchParams: Search }) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    return (
        <Suspense fallback={null}>
            <PreviewContent id={id} searchParams={searchParams} />
        </Suspense>
    );
}

async function PreviewContent({ id, searchParams }: { id: string; searchParams: Search }) {
    const query = await searchParams;
    const postId = postIdParam(id);
    const token = typeof query.t === "string" ? query.t : null;
    const post = postId === null ? null : await getPostPreview(postId, token);
    if (!post) {
        const t = await getTranslations("Blog.preview");
        return (
            <Notice tone="warning" title={t("title")}>
                {t("expired")}
            </Notice>
        );
    }
    const [products, baseUrl, tenant] = await Promise.all([
        getPostProducts(post.document, post.refs),
        getShopOrigin(),
        requireTenant(),
    ]);
    return (
        <DefaultPostView
            post={post}
            products={products}
            baseUrl={baseUrl}
            shopName={tenant.branding.name}
            shopLogo={tenant.branding.logoUrl ?? null}
            preview
        />
    );
}

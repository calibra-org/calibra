import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { postIdParam } from "#/lib/blog/params";
import { getPostPreview, getPostProducts, getShopOrigin } from "#/lib/data";
import { LiveHole } from "#/lib/live-hole";
import { PostPreviewSkeleton } from "#/templates/bazaar/blog/preview-skeleton";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { Container } from "#/templates/bazaar/ui/layout";
import { Notice } from "#/templates/bazaar/ui/notice";
import { PostView } from "#/templates/bazaar/views/post";

type Params = Promise<{ locale: string; id: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ params, searchParams }: { params: Params; searchParams: Search }): Promise<Metadata> {
    const [{ id }, query, t] = await Promise.all([params, searchParams, getTranslations("bazaar.blog.preview")]);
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
 * `/blog/_preview/{id}?t=…` (bazaar): the admin's preview of a post's draft (blog spec §3.8). The
 * token is runtime data, so the draft is read inside a live hole, never cached (`no-store`); the
 * proxy answers it `private, no-store` with `X-Robots-Tag: noindex`. A missing, expired or foreign
 * token, or one minted for another post, shows a notice instead of the post.
 */
export default async function PostPreviewPage({ params, searchParams }: { params: Params; searchParams: Search }) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    return (
        <LiveHole fallback={<PostPreviewSkeleton />}>
            <PreviewHole id={id} searchParams={searchParams} />
        </LiveHole>
    );
}

async function PreviewHole({ id, searchParams }: { id: string; searchParams: Search }) {
    const query = await searchParams;
    const postId = postIdParam(id);
    const token = typeof query.t === "string" ? query.t : null;
    const post = postId === null ? null : await getPostPreview(postId, token);
    if (!post) {
        const t = await getTranslations("bazaar.blog.preview");
        return (
            <Container className="py-6 lg:py-10">
                <Notice tone="warning" title={t("title")}>
                    {t("expired")}
                </Notice>
            </Container>
        );
    }
    const [products, shell, baseUrl] = await Promise.all([
        getPostProducts(post.document, post.refs),
        getBazaarShell(),
        getShopOrigin(),
    ]);
    return <PostView post={post} products={products} shell={shell} baseUrl={baseUrl} preview />;
}

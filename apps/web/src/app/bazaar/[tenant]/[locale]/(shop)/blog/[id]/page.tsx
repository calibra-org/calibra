import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { postIdParam } from "#/lib/blog/params";
import { postImages, postMetadata } from "#/lib/blog/seo";
import { PageBoundary } from "#/lib/client/page-boundary";
import { getPostProducts, getPublishedPost, getShopOrigin } from "#/lib/data";
import { PostSkeleton } from "#/templates/bazaar/blog/skeletons";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { PostView } from "#/templates/bazaar/views/post";

type Params = Promise<{ locale: string; id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { locale, id } = await params;
    const postId = postIdParam(id);
    const post = postId === null ? null : await getPublishedPost(postId);
    if (!post) return {};
    const [baseUrl, shell] = await Promise.all([getShopOrigin(), getBazaarShell()]);
    return postMetadata({
        post,
        locale,
        baseUrl,
        image: postImages(post, shell.brand.logoUrl)[0] ?? null,
        shopName: shell.brand.name,
    });
}

/**
 * `/blog/{slug}` (bazaar), reached through the proxy's rewrite to the post id: a live post from the
 * cached loader, its product blocks read from the catalog (never stored in the post), streamed into
 * the post's placeholder. An id that names no post answers 404 before anything streams, so the status
 * is right; a post that is no longer live (a race with a hide or a trash) renders the 404 in place.
 */
export default async function PostPage({ params }: { params: Params }) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    const postId = postIdParam(id);
    if (postId === null) notFound();
    return (
        <PageBoundary fallback={<PostSkeleton />}>
            <Post id={postId} />
        </PageBoundary>
    );
}

async function Post({ id }: { id: number }) {
    const [post, shell, baseUrl] = await Promise.all([getPublishedPost(id), getBazaarShell(), getShopOrigin()]);
    if (!post) notFound();
    const products = await getPostProducts(post.document, post.refs);
    return <PostView post={post} products={products} shell={shell} baseUrl={baseUrl} />;
}

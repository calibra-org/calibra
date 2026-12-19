import { useTranslations } from "next-intl";

import type { StorefrontPost } from "#/lib/data";

import { PostGrid, PostShelf } from "./post-card";
import { BlogSectionHeader } from "./section-header";

/**
 * «بیشتر بخوانید»: up to three related posts (same category, then shared tags, then the latest;
 * chosen by the API, the previous / next posts left out) under the magazine's rule, a swipeable row
 * on phones and three across from `lg`; two share the row in halves, so no slot is left empty.
 */
export function RelatedPosts({ posts }: { posts: StorefrontPost["related"] }) {
    const t = useTranslations("bazaar.blog");
    if (posts.length === 0) return null;
    return (
        <section className="flex flex-col gap-6" aria-labelledby="related-posts">
            <BlogSectionHeader id="related-posts" title={t("related")} />
            {posts.length === 2 ? (
                <PostGrid posts={posts} className="lg:grid-cols-2" />
            ) : (
                <PostShelf posts={posts} label={t("related")} />
            )}
        </section>
    );
}

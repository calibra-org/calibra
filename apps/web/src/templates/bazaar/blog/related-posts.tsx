import { useTranslations } from "next-intl";

import type { StorefrontPost } from "#/lib/data";

import { SectionHeader } from "../ui/layout";

import { POST_GRID } from "./frame";
import { PostCard } from "./post-card";

/** Up to three related posts (same category, then shared tags, then the latest; chosen by the API). */
export function RelatedPosts({ posts }: { posts: StorefrontPost["related"] }) {
    const t = useTranslations("bazaar.blog");
    if (posts.length === 0) return null;
    return (
        <section className="flex flex-col gap-3" aria-labelledby="related-posts">
            <SectionHeader title={<span id="related-posts">{t("related")}</span>} />
            <ul className={POST_GRID}>
                {posts.map((post) => (
                    <li key={post.id} className="flex [&>article]:flex-1">
                        <PostCard post={post} headingAs="h3" />
                    </li>
                ))}
            </ul>
        </section>
    );
}

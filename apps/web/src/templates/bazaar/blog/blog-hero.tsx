import type { StorefrontPostCard } from "#/lib/data";

import { PostCard } from "./post-card";

/** The pinned post at the top of the blog's first page: the hero card, its cover loaded eagerly. */
export function BlogHero({ post }: { post: StorefrontPostCard }) {
    return <PostCard post={post} variant="hero" priority />;
}

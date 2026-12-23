import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { publicByline } from "#/lib/blog/author";
import { meaningfulUpdate } from "#/lib/blog/updated";
import type { StorefrontPost } from "#/lib/data";
import { formatDate } from "#/lib/format";
import { routes } from "#/lib/routes";
import { brandMonogram } from "#/lib/tenant/branding";

import { cn } from "../lib/cn";
import type { ShopBrand } from "../shell/brand";
import { ShopLink } from "../ui/link";
import { FOCUS_RING } from "../ui/styles";

import { POST_AUTHOR, POST_AVATAR, POST_BYLINE, POST_EXCERPT, POST_KICKER, POST_TITLE } from "./frame";
import { PostMeta } from "./post-meta";

/** The first letter of a person's name for the byline avatar. */
function initialOf(name: string): string {
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    return segmenter.segment(name.trim())[Symbol.iterator]().next().value?.segment ?? "";
}

/** The byline's round mark: the shop's logo (or its monogram) for the editorial desk, a person's initial otherwise. */
function BylineAvatar({ kind, name, brand }: { kind: "person" | "shop"; name: string; brand: ShopBrand }) {
    if (kind === "shop" && brand.logoUrl) {
        return (
            // oxlint-disable-next-line nextjs/no-img-element -- shop logos are often SVG on an arbitrary host (as BrandMark)
            <img src={brand.logoUrl} alt="" className={cn(POST_AVATAR, "bg-surface object-contain p-1.5 ring-1 ring-divider")} />
        );
    }
    return (
        <span
            aria-hidden="true"
            className={cn(
                POST_AVATAR,
                "grid place-items-center text-[1rem] font-bold",
                kind === "shop" ? "bg-accent text-accent-foreground" : "bg-accent-soft text-accent-ink",
            )}
        >
            {kind === "shop" ? brandMonogram(brand.name) : initialOf(name)}
        </span>
    );
}

/**
 * A post's head on the reading axis: the category as an ink kicker (with a quiet «به‌روز شده» when
 * the content changed more than a day after publishing), the title, the excerpt as a standfirst, and
 * the byline row between two hairlines: the avatar, the public byline (a login name or role word
 * reads as the shop's editorial desk), the date, reading time and comment count, and the share button at the end.
 */
export function PostHeader({
    post,
    brand,
    share,
    withComments = false,
}: {
    post: StorefrontPost;
    brand: ShopBrand;
    share?: ReactNode;
    /** Show the comment count link (not in the draft preview, nor on a closed post with none). */
    withComments?: boolean;
}) {
    const t = useTranslations("bazaar.blog");
    const locale = useLocale();
    const byline = publicByline(post.author_name, brand.name);
    const updated = meaningfulUpdate(post.published_at, post.content_updated_at);
    return (
        <header className="flex flex-col">
            {post.primary_category || updated ? (
                <p className={cn("flex flex-wrap items-center gap-x-2 gap-y-1", POST_KICKER)}>
                    {post.primary_category ? (
                        <ShopLink
                            href={routes.blogCategory.generate({ id: post.primary_category.slug })}
                            className={cn(
                                "rounded-control font-bold text-accent-ink hover:underline hover:underline-offset-[0.4em]",
                                FOCUS_RING,
                            )}
                        >
                            {post.primary_category.name}
                        </ShopLink>
                    ) : null}
                    {updated ? (
                        <span
                            className={cn(
                                "inline-flex items-center gap-1.5 font-medium whitespace-nowrap text-success-ink",
                                post.primary_category && "before:me-0.5 before:text-border-strong before:content-['·']",
                            )}
                        >
                            <span aria-hidden="true" className="size-1.5 rounded-full bg-success" />
                            <time dateTime={updated}>{t("updatedOn", { date: formatDate(updated, locale) })}</time>
                        </span>
                    ) : null}
                </p>
            ) : null}
            <h1 className={POST_TITLE}>{post.title}</h1>
            {post.excerpt ? <p className={POST_EXCERPT}>{post.excerpt}</p> : null}
            <div className={POST_BYLINE}>
                <BylineAvatar kind={byline.kind} name={byline.name} brand={brand} />
                <div className="flex min-w-0 flex-1 flex-col">
                    <p className={cn("truncate", POST_AUTHOR)}>
                        {byline.kind === "shop" ? t("shopByline", { shop: byline.name }) : byline.name}
                    </p>
                    <PostMeta
                        publishedAt={post.published_at}
                        minutes={post.reading_minutes}
                        comments={
                            withComments && (post.comments_enabled || post.comment_count > 0) ? post.comment_count : undefined
                        }
                    />
                </div>
                {share ? <div className="ms-auto shrink-0">{share}</div> : null}
            </div>
        </header>
    );
}

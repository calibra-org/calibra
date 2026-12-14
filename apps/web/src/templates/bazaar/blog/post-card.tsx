import { Newspaper, Pin } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import type { StorefrontPostCard } from "#/lib/data";
import { formatDate, formatNumber } from "#/lib/format";
import { routes } from "#/lib/routes";

import { cn } from "../lib/cn";
import { Badge } from "../ui/badge";
import { ShopLink } from "../ui/link";
import { badgeClasses, FOCUS_RING, PRESSABLE } from "../ui/styles";

import { PostImage } from "./body/post-image";

export type PostCardVariant = "default" | "hero" | "compact";

/** `sizes` per card look: a third of the shop width in the grid, two thirds for the hero, a thumbnail for compact rows. */
const COVER_SIZES: Record<PostCardVariant, string> = {
    default: "(min-width: 1024px) 26rem, (min-width: 640px) 50vw, 100vw",
    hero: "(min-width: 1024px) 50rem, 100vw",
    compact: "7rem",
};

/**
 * A live post in a list (blog spec §7.4): the cover at 16:10, the primary category, the title (two
 * lines), the excerpt (two lines), the Jalali date and the reading time. `hero` lays it beside a
 * large cover for the pinned post; `compact` is a thumbnail row (related posts on phones, prev/next).
 * The whole card is one link (the title's, stretched), so it is one tab stop.
 */
export function PostCard({
    post,
    variant = "default",
    priority = false,
    headingAs: Heading = "h2",
}: {
    post: StorefrontPostCard;
    variant?: PostCardVariant;
    priority?: boolean;
    headingAs?: "h2" | "h3";
}) {
    const t = useTranslations("bazaar.blog");
    const locale = useLocale();
    const href = routes.post.generate({ id: post.slug });
    const hero = variant === "hero";
    const compact = variant === "compact";
    return (
        <article
            className={cn(
                "group relative flex overflow-hidden rounded-card border border-divider bg-surface transition-shadow hover:shadow-card-hover",
                PRESSABLE.card,
                compact ? "flex-row items-center gap-3 p-2" : "flex-col",
                hero && "lg:flex-row",
            )}
        >
            <div
                className={cn(
                    "relative shrink-0 overflow-hidden bg-muted",
                    compact ? "aspect-square w-24 rounded-control" : "aspect-[16/10] w-full",
                    hero && "lg:w-3/5",
                )}
            >
                {post.cover ? (
                    <PostImage
                        src={post.cover.url}
                        alt={post.cover.alt ?? ""}
                        width={post.cover.width}
                        height={post.cover.height}
                        sizes={COVER_SIZES[variant]}
                        priority={priority}
                        className="absolute inset-0 size-full object-cover"
                    />
                ) : (
                    <span className="absolute inset-0 grid place-items-center text-muted-foreground">
                        <Newspaper aria-hidden="true" className={compact ? "size-6" : "size-10"} />
                    </span>
                )}
            </div>
            <div
                className={cn(
                    "flex min-w-0 flex-1 flex-col gap-2",
                    compact ? "py-1 pe-1" : "p-4",
                    hero && "lg:justify-center lg:p-8",
                )}
            >
                {!compact && (post.primary_category || post.pinned) ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                        {post.pinned ? (
                            <Badge tone="accent" icon={<Pin aria-hidden="true" className="size-3" />}>
                                {t("pinned")}
                            </Badge>
                        ) : null}
                        {post.primary_category ? (
                            <ShopLink
                                href={routes.blogCategory.generate({ id: post.primary_category.slug })}
                                className={badgeClasses({
                                    tone: "neutral",
                                    className: cn("relative z-10 hover:text-accent-ink", FOCUS_RING),
                                })}
                            >
                                {post.primary_category.name}
                            </ShopLink>
                        ) : null}
                    </div>
                ) : null}
                <Heading
                    className={cn(
                        "font-bold text-foreground",
                        compact ? "line-clamp-2 text-body" : "line-clamp-2 text-title-sm",
                        hero && "lg:text-headline lg:leading-9",
                    )}
                >
                    <ShopLink
                        href={href}
                        className={cn("rounded-control after:absolute after:inset-0 hover:text-accent-ink", FOCUS_RING)}
                    >
                        {post.title}
                    </ShopLink>
                </Heading>
                {!compact && post.excerpt ? (
                    <p className={cn("text-body-sm leading-6 text-muted-foreground", hero ? "line-clamp-3" : "line-clamp-2")}>
                        {post.excerpt}
                    </p>
                ) : null}
                <p className="mt-auto flex flex-wrap items-center gap-x-2 text-caption text-muted-foreground">
                    <time dateTime={post.published_at}>{formatDate(post.published_at, locale)}</time>
                    <span aria-hidden="true">·</span>
                    <span>{t("readingTime", { minutes: formatNumber(post.reading_minutes, locale) })}</span>
                </p>
            </div>
        </article>
    );
}

/** Covers loaded eagerly at the top of a list with no hero: the first row from `lg`. */
export const EAGER_POST_CARDS = 3;

/**
 * A grid of post cards (one column on phones, two on tablets, three from `lg`). `eager` cards from the
 * start load their covers with priority: pass {@link EAGER_POST_CARDS} when the grid opens the page
 * (its first cover is then the likely LCP), `0` under a hero.
 */
export function PostGrid({
    posts,
    eager = 0,
    className,
}: {
    posts: readonly StorefrontPostCard[];
    eager?: number;
    className?: string;
}) {
    return (
        <ul className={cn("grid gap-4 sm:grid-cols-2 lg:grid-cols-3", className)}>
            {posts.map((post, index) => (
                <li key={post.id} className="flex">
                    <div className="flex w-full flex-col [&>article]:flex-1">
                        <PostCard post={post} priority={index < eager} />
                    </div>
                </li>
            ))}
        </ul>
    );
}

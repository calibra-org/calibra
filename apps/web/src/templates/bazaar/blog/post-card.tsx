import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { StorefrontPostCard } from "#/lib/data";
import { routes } from "#/lib/routes";

import { cn } from "../lib/cn";
import { ChevronBack, ChevronForward } from "../ui/layout";
import { ShopLink } from "../ui/link";
import { FOCUS_RING } from "../ui/styles";

import { PostImage } from "./body/post-image";
import { PostMeta } from "./post-meta";
import { TypeCover } from "./type-cover";

/**
 * `default`: the borderless grid card (3:2 cover, kicker, title, excerpt, meta). `list`: a row with
 * a square thumbnail and no excerpt (the «تازه‌ها» column). `lead`: the large story that opens the
 * index (cover above) or a category (`layout="split"`: cover beside it from `lg`).
 */
export type PostCardVariant = "default" | "list" | "lead";

/** `sizes` per card look: a third of the shop width in the grid, two thirds for the lead, a thumbnail for rows. */
const COVER_SIZES = {
    default: "(min-width: 1024px) 24rem, (min-width: 640px) 50vw, 100vw",
    list: "6rem",
    stacked: "(min-width: 1280px) 50rem, (min-width: 1024px) 66vw, 100vw",
    split: "(min-width: 1280px) 46rem, (min-width: 1024px) 58vw, 100vw",
} as const;

/** The cover zoom on hover: kept inside the rounded box, off for reduced motion. */
const COVER_ZOOM =
    "transition-transform duration-500 ease-out-expo group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:transform-none";

/** The title link's hover: an accent underline, no colour change. The link is stretched over the card. */
const TITLE_LINK = cn(
    "rounded-control decoration-accent decoration-2 underline-offset-[0.4em] after:absolute after:inset-0 group-hover:underline",
    FOCUS_RING,
);

/** The card's picture or, without one, its typographic cover; fills a positioned box. */
function Cover({ post, sizes, priority }: { post: StorefrontPostCard; sizes: string; priority: boolean }) {
    if (!post.cover) return <TypeCover seed={post.id} />;
    return (
        <PostImage
            src={post.cover.url}
            alt={post.cover.alt ?? ""}
            width={post.cover.width}
            height={post.cover.height}
            sizes={sizes}
            priority={priority}
            className={cn("absolute inset-0 size-full object-cover", COVER_ZOOM)}
        />
    );
}

/** The category kicker: its own link above the stretched title link, so it stays clickable. */
function Kicker({ post, prefix }: { post: StorefrontPostCard; prefix?: string | null }) {
    if (!post.primary_category && !prefix) return null;
    return (
        <p className="text-meta font-bold text-accent-ink">
            {prefix ? <span>{prefix}</span> : null}
            {prefix && post.primary_category ? (
                <span aria-hidden="true" className="mx-1.5 text-accent-ink/50">
                    ·
                </span>
            ) : null}
            {post.primary_category ? (
                <ShopLink
                    href={routes.blogCategory.generate({ id: post.primary_category.slug })}
                    className={cn("relative z-10 rounded-control hover:underline hover:underline-offset-[0.4em]", FOCUS_RING)}
                >
                    {post.primary_category.name}
                </ShopLink>
            ) : null}
        </p>
    );
}

/**
 * A live post in a list. Borderless: the cover's rounded box and the type carry the card, space
 * separates cards. The whole card is one link (the title's, stretched), so it is one tab stop; the
 * category kicker is a second, separate link. A post without a cover gets its editorial art cover.
 * `showPinned` (the index lead only) prefixes the kicker with «برگزیده».
 */
export function PostCard({
    post,
    variant = "default",
    layout = "stacked",
    priority = false,
    showPinned = false,
    byline,
    kicker = true,
    headingAs: Heading = "h3",
}: {
    post: StorefrontPostCard;
    variant?: PostCardVariant;
    /** The lead's arrangement: cover above (`stacked`, the index) or beside from `lg` (`split`, a category). */
    layout?: "stacked" | "split";
    priority?: boolean;
    showPinned?: boolean;
    /** The lead's byline (`publicByline`), shown before the date. */
    byline?: ReactNode;
    /** Show the category kicker (off in a category's own archive, where it would only repeat or confuse). */
    kicker?: boolean;
    headingAs?: "h2" | "h3";
}) {
    const t = useTranslations("bazaar.blog");
    const href = routes.post.generate({ id: post.slug });
    const pinnedPrefix = showPinned && post.pinned ? t("pinnedKicker") : null;

    if (variant === "list") {
        return (
            <article className="group relative flex items-start gap-4">
                <div className="relative isolate size-20 shrink-0 overflow-hidden rounded-card bg-muted media-shimmer lg:size-24">
                    <Cover post={post} sizes={COVER_SIZES.list} priority={priority} />
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                    {kicker ? <Kicker post={post} /> : null}
                    <Heading className="line-clamp-2 text-[1rem] leading-7 font-bold text-foreground lg:text-[1.0625rem]">
                        <ShopLink href={href} className={TITLE_LINK}>
                            {post.title}
                        </ShopLink>
                    </Heading>
                    <PostMeta publishedAt={post.published_at} minutes={post.reading_minutes} />
                </div>
            </article>
        );
    }

    if (variant === "lead") {
        const split = layout === "split";
        return (
            <article
                className={cn("group relative flex flex-col", split && "lg:grid lg:grid-cols-12 lg:items-center lg:gap-x-8")}
            >
                <div
                    className={cn(
                        "relative isolate -mx-4 overflow-hidden bg-muted media-shimmer sm:mx-0 sm:rounded-tile",
                        split ? "aspect-[3/2] lg:col-span-7" : "aspect-video",
                    )}
                >
                    <Cover post={post} sizes={split ? COVER_SIZES.split : COVER_SIZES.stacked} priority={priority} />
                </div>
                <div className={cn("flex flex-col pt-5", split && "lg:col-span-5 lg:pt-0")}>
                    {kicker ? <Kicker post={post} prefix={pinnedPrefix} /> : null}
                    <Heading
                        className={cn(
                            "mt-3 font-heading font-black text-balance text-foreground",
                            split ? "text-lead-title lg:text-[2rem] lg:leading-[1.45]" : "text-lead-title lg:text-lead-title-lg",
                        )}
                    >
                        <ShopLink href={href} className={TITLE_LINK}>
                            {post.title}
                        </ShopLink>
                    </Heading>
                    {post.excerpt ? (
                        <p className="mt-3 line-clamp-3 text-lede text-pretty text-muted-foreground lg:text-lede-lg">
                            {post.excerpt}
                        </p>
                    ) : null}
                    <PostMeta publishedAt={post.published_at} minutes={post.reading_minutes} byline={byline} className="mt-4" />
                </div>
            </article>
        );
    }

    return (
        <article className="group relative flex flex-col">
            <div className="relative isolate aspect-[3/2] overflow-hidden rounded-tile bg-muted media-shimmer">
                <Cover post={post} sizes={COVER_SIZES.default} priority={priority} />
            </div>
            <div className="flex flex-col gap-2 pt-4">
                {kicker ? <Kicker post={post} /> : null}
                <Heading className="line-clamp-3 font-heading text-card-title font-extrabold text-balance text-foreground lg:text-card-title-lg">
                    <ShopLink href={href} className={TITLE_LINK}>
                        {post.title}
                    </ShopLink>
                </Heading>
                {post.excerpt ? (
                    <p className="line-clamp-2 text-[0.9375rem] leading-7 text-pretty text-muted-foreground">{post.excerpt}</p>
                ) : null}
                <PostMeta publishedAt={post.published_at} minutes={post.reading_minutes} className="mt-1" />
            </div>
        </article>
    );
}

/**
 * The previous / next post as a muted text tile (no picture): the direction label with its chevron,
 * then the title. The tile is the link.
 */
export function PostTextCard({
    post,
    label,
    side,
    rel,
}: {
    post: Pick<StorefrontPostCard, "slug" | "title">;
    label: string;
    side: "start" | "end";
    rel?: "prev" | "next";
}) {
    return (
        <ShopLink
            href={routes.post.generate({ id: post.slug })}
            rel={rel}
            className={cn(
                "flex min-w-0 flex-col gap-1 rounded-tile bg-muted p-5 transition-colors hover:bg-muted/70",
                side === "end" && "items-end text-end",
                FOCUS_RING,
            )}
        >
            <span className="flex items-center gap-1 text-meta font-bold text-muted-foreground">
                {side === "start" ? <ChevronBack className="size-3.5" /> : null}
                {label}
                {side === "end" ? <ChevronForward className="size-3.5" /> : null}
            </span>
            <span className="line-clamp-2 font-heading text-card-title-lg font-extrabold text-balance text-foreground">
                {post.title}
            </span>
        </ShopLink>
    );
}

/** Covers loaded eagerly at the top of a list with no lead: the first row from `lg`. */
export const EAGER_POST_CARDS = 3;

/**
 * A grid of borderless post cards (one column on phones, two from `sm`, three from `lg`). `eager`
 * cards from the start load their covers with priority: pass {@link EAGER_POST_CARDS} when the grid
 * opens the page (its first cover is then the likely LCP), `0` under a lead. A short last row stays
 * at the start (a chronological feed, not a mosaic).
 */
export function PostGrid({
    posts,
    eager = 0,
    headingAs = "h3",
    kicker = true,
    className,
}: {
    posts: readonly StorefrontPostCard[];
    eager?: number;
    headingAs?: "h2" | "h3";
    kicker?: boolean;
    className?: string;
}) {
    return (
        <ul className={cn("grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3 lg:gap-x-8 lg:gap-y-12", className)}>
            {posts.map((post, index) => (
                <li key={post.id}>
                    <PostCard post={post} priority={index < eager} headingAs={headingAs} kicker={kicker} />
                </li>
            ))}
        </ul>
    );
}

/**
 * A shelf of post cards: a swipeable row of 85%-wide cards on phones (45% on tablets) with the next
 * one peeking, three across from `lg`. Pure CSS scroll-snap, no client code.
 */
export function PostShelf({ posts, label }: { posts: readonly StorefrontPostCard[]; label: string }) {
    return (
        <ul
            aria-label={label}
            data-drag-scroll=""
            className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-x-4 overflow-x-auto overscroll-x-contain px-4 scrollbar-none lg:mx-0 lg:grid lg:grid-cols-3 lg:gap-x-8 lg:overflow-visible lg:px-0"
        >
            {posts.map((post) => (
                <li key={post.id} className="w-[85%] shrink-0 snap-start sm:w-[45%] lg:w-auto">
                    <PostCard post={post} />
                </li>
            ))}
        </ul>
    );
}

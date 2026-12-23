import { Share2 } from "lucide-react";
import { useTranslations } from "next-intl";

import type { ArchiveKind } from "#/lib/blog/paths";
import { routes } from "#/lib/routes";

import { cn } from "../lib/cn";
import { ChipLink } from "../ui/chip";
import { Skeleton, SkeletonText } from "../ui/feedback";
import { Breadcrumbs, Container, type Crumb, SectionHeader } from "../ui/layout";
import { Notice } from "../ui/notice";
import { iconButtonClasses } from "../ui/styles";

import {
    ASIDE_BOX,
    ASIDE_ROW,
    ASIDE_ROW_IMAGE,
    ASIDE_ROW_KIND,
    ASIDE_ROW_NAME,
    ASIDE_TITLE,
    CARD_BOX,
    CARD_COVER,
    CARD_EXCERPT,
    CARD_META,
    CARD_PAD,
    CARD_TEXT,
    CARD_TITLE,
    CHIPS_NAV,
    CHIPS_ROW,
    HERO,
    LIST_COUNT,
    LIST_DESCRIPTION,
    LIST_KICKER,
    LIST_PAGE,
    LIST_TITLE,
    POST_AUTHOR,
    POST_AVATAR,
    POST_BODY,
    POST_BYLINE,
    POST_COLUMNS,
    POST_COLUMNS_ASIDE,
    POST_COVER,
    POST_COVER_SHOT,
    POST_CRUMBS,
    POST_END,
    POST_EXCERPT,
    POST_GRID,
    POST_KICKER,
    POST_PAGE,
    POST_SHEET,
    POST_TITLE,
    POST_WIDTH,
} from "./frame";

/**
 * How the blog looks after a click on a page that is not cached yet (a page's own HTML always has its
 * content, see `PageBoundary`). Each placeholder sits on the same frame as the real part (`frame.ts`) and shows
 * the most common case: a title and an excerpt of one line, a pinned post over a row of three.
 */

/** The page's one "loading" text for screen readers, out of flow. */
export function Loading() {
    const t = useTranslations("bazaar.common");
    return (
        <output aria-busy="true" className="sr-only">
            {t("loading")}
        </output>
    );
}

/** Real breadcrumbs up to the page itself, whose own name is a bar in the same line box. */
export function CrumbsSkeleton({ trail, size, className }: { trail: Crumb[]; size?: "sm" | "meta"; className?: string }) {
    return (
        <Breadcrumbs
            size={size}
            className={className}
            items={[...trail, { label: "\u00a0" }]}
            currentClassName="block h-[0.75em] w-32 animate-shimmer overflow-hidden rounded-pill bg-muted"
        />
    );
}

function PostCardSkeleton({ hero = false }: { hero?: boolean }) {
    return (
        <div className={cn("flex w-full flex-col overflow-hidden", CARD_BOX, hero && HERO.card)}>
            <Skeleton className={cn("shrink-0 rounded-none", CARD_COVER, hero && HERO.cover)} />
            <div className={cn(CARD_TEXT, CARD_PAD, hero && HERO.text)}>
                <Skeleton className="h-5 w-16 rounded-pill" />
                <SkeletonText className={cn(CARD_TITLE, hero && HERO.title)} widths={["w-3/5"]} />
                <SkeletonText
                    className={CARD_EXCERPT}
                    lines={hero ? 2 : 1}
                    widths={hero ? ["w-4/5", "w-2/5 lg:hidden"] : ["w-4/5"]}
                />
                <SkeletonText className={cn("mt-auto", CARD_META)} widths={["w-32"]} />
            </div>
        </div>
    );
}

function PostGridSkeleton({ count }: { count: number }) {
    return (
        <div aria-hidden="true" className={POST_GRID}>
            {Array.from({ length: count }, (_, index) => (
                <PostCardSkeleton key={index} />
            ))}
        </div>
    );
}

/** Cards on an archive's first page (one row from `lg`), and on a later one, which only a long archive has. */
const cardsOn = (page: number) => (page > 1 ? 6 : 3);

/**
 * The blog index under its heading (`BlogIndexFrame` shows the heading at once): the chips, the
 * pinned post on the first page and the grid.
 */
export function BlogPostsSkeleton({ page }: { page: number }) {
    const t = useTranslations("bazaar.blog");
    return (
        <>
            <Loading />
            <div className={CHIPS_NAV}>
                <div className={CHIPS_ROW}>
                    <ChipLink href={routes.blog.generate()} active>
                        {t("allPosts")}
                    </ChipLink>
                    {["w-20", "w-22", "w-18"].map((width) => (
                        <Skeleton key={width} className={cn("h-8 shrink-0 rounded-pill", width)} />
                    ))}
                </div>
            </div>
            {page === 1 ? <PostCardSkeleton hero /> : null}
            <PostGridSkeleton count={cardsOn(page)} />
        </>
    );
}

/** A category's or a tag's archive: only its kind is known before it is read. */
export function BlogArchiveSkeleton({ kind, page }: { kind: ArchiveKind; page: number }) {
    const t = useTranslations("bazaar.blog");
    return (
        <Container className={LIST_PAGE}>
            <Loading />
            <CrumbsSkeleton trail={[{ label: t("heading"), href: routes.blog.generate() }]} />
            <div className="flex flex-col gap-1">
                {kind === "category" ? <p className={LIST_KICKER}>{t("archive.category")}</p> : null}
                <SkeletonText className={LIST_TITLE} widths={["w-44"]} />
                {kind === "category" ? <SkeletonText className={LIST_DESCRIPTION} widths={["w-3/5"]} /> : null}
                <SkeletonText className={LIST_COUNT} widths={["w-16"]} />
            </div>
            <PostGridSkeleton count={cardsOn(page)} />
        </Container>
    );
}

/** The side column's products box. */
function AsideSkeleton() {
    return (
        <div aria-hidden="true" className="hidden lg:block">
            <div className={ASIDE_BOX}>
                <SkeletonText className={ASIDE_TITLE} widths={["w-28"]} />
                {[0, 1, 2].map((row) => (
                    <div key={row} className={ASIDE_ROW}>
                        <Skeleton className={ASIDE_ROW_IMAGE} />
                        <div className="flex min-w-0 flex-1 flex-col">
                            <SkeletonText className={ASIDE_ROW_KIND} widths={["w-2/5"]} />
                            <SkeletonText className={ASIDE_ROW_NAME} widths={["w-3/5"]} />
                            <SkeletonText className="text-price-sm" widths={["w-1/2"]} />
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}

/** A few lines of the article under a heading. */
function ParagraphSkeleton({ lines }: { lines: number }) {
    return (
        <>
            <SkeletonText className="mt-10 mb-3 text-article-h2 lg:mt-12 lg:text-article-h2-lg" widths={["w-2/5"]} />
            <SkeletonText className="mb-6 text-article lg:text-article-lg" lines={lines} />
        </>
    );
}

/** A post: the breadcrumbs, the sheet (head, cover, first lines) and the side column. `preview` adds the draft's own notice. */
export function PostSkeleton({ preview = false }: { preview?: boolean }) {
    const t = useTranslations("bazaar.blog");
    return (
        <Container className={POST_PAGE}>
            <Loading />
            <div className={POST_WIDTH}>
                {preview ? (
                    <Notice tone="warning" title={t("preview.title")} className="mb-4" live={false}>
                        {t("preview.notice")}
                    </Notice>
                ) : null}
                <CrumbsSkeleton
                    size="meta"
                    className={POST_CRUMBS}
                    trail={[{ label: t("heading"), href: routes.blog.generate() }]}
                />
                <div className={cn(POST_COLUMNS, POST_COLUMNS_ASIDE)}>
                    <div aria-hidden="true" className={POST_SHEET}>
                        <SkeletonText className={POST_KICKER} widths={["w-20"]} />
                        <SkeletonText className={POST_TITLE} widths={["w-3/5"]} />
                        <SkeletonText className={POST_EXCERPT} widths={["w-4/5"]} />
                        <div className={POST_BYLINE}>
                            <Skeleton shape="circle" className={POST_AVATAR} />
                            <div className="flex min-w-0 flex-1 flex-col">
                                <SkeletonText className={POST_AUTHOR} widths={["w-24"]} />
                                <SkeletonText className="text-meta" widths={["w-44"]} />
                            </div>
                            {preview ? null : (
                                <span className={cn("ms-auto shrink-0", iconButtonClasses({ variant: "muted", size: "md" }))}>
                                    <Share2 className="size-[1.125rem]" />
                                </span>
                            )}
                        </div>
                        <div
                            className={cn("overflow-hidden rounded-card", POST_COVER, POST_COVER_SHOT.box)}
                            style={{ aspectRatio: POST_COVER_SHOT.ratio }}
                        >
                            <Skeleton className="size-full rounded-none" />
                        </div>
                        <div className={POST_BODY}>
                            <SkeletonText className="mb-6 text-lede lg:text-lede-lg" lines={2} />
                            <ParagraphSkeleton lines={4} />
                            <Skeleton className="my-10 aspect-[2/1] w-full" />
                            <ParagraphSkeleton lines={5} />
                            <ParagraphSkeleton lines={4} />
                            <ParagraphSkeleton lines={3} />
                        </div>
                    </div>
                    <AsideSkeleton />
                </div>
                <div aria-hidden="true" className={POST_END}>
                    <SectionHeader title={t("related")} />
                    <PostGridSkeleton count={3} />
                </div>
            </div>
        </Container>
    );
}

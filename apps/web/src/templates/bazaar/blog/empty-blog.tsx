import { Newspaper } from "lucide-react";
import { useTranslations } from "next-intl";

import type { StorefrontPostCard } from "#/lib/data";
import { routes } from "#/lib/routes";

import { ButtonLink } from "../ui/button";
import { ChevronForward } from "../ui/layout";

import { PostGrid } from "./post-card";
import { BlogSectionHeader } from "./section-header";

/**
 * The magazine with nothing to show yet. `blog`: no post at all; one sentence and a way to the
 * shop. `archive`: a category or tag with no live post yet; `missing`: a blog URL that names no
 * live post (the blog's 404). Both lead back to the magazine and show its newest posts (`others`,
 * up to three) so the page is never a dead end; `missing` titles the page with its `h1`.
 */
export function EmptyBlog({
    variant = "blog",
    others = [],
}: {
    variant?: "blog" | "archive" | "missing";
    others?: readonly StorefrontPostCard[];
}) {
    const t = useTranslations("bazaar.blog");
    const missing = variant === "missing";
    const archive = variant === "archive" || missing;
    const more = archive ? others.slice(0, 3) : [];
    const Title = missing ? "h1" : "h2";
    return (
        <div className="flex flex-col gap-16">
            <div className="flex flex-col items-center gap-3 py-12 text-center lg:py-20">
                <span className="mb-2 grid size-14 place-items-center rounded-full bg-muted text-muted-foreground">
                    <Newspaper aria-hidden="true" strokeWidth={1.75} className="size-6" />
                </span>
                <Title className="font-heading text-article-h3 font-extrabold text-balance text-foreground lg:text-article-h3-lg">
                    {emptyCopy(t, variant).title}
                </Title>
                <p className="max-w-sm text-[0.9375rem] leading-7 text-pretty text-muted-foreground">
                    {emptyCopy(t, variant).body}
                </p>
                <ButtonLink
                    href={archive ? routes.blog.generate() : routes.products.generate()}
                    variant="outline"
                    className="mt-3"
                    iconEnd={<ChevronForward />}
                >
                    {archive ? t("archive.backToBlog") : t("empty.action")}
                </ButtonLink>
            </div>
            {more.length > 0 ? (
                <section aria-labelledby="blog-others" className="flex flex-col gap-8">
                    <BlogSectionHeader id="blog-others" title={t("archive.otherPosts")} href={routes.blog.generate()} />
                    <PostGrid posts={more} />
                </section>
            ) : null}
        </div>
    );
}

/** The title and line of each empty state. */
function emptyCopy(
    t: (
        key: "notFound.title" | "notFound.body" | "archive.emptyTitle" | "archive.emptyBody" | "empty.title" | "empty.body",
    ) => string,
    variant: "blog" | "archive" | "missing",
): { title: string; body: string } {
    if (variant === "missing") return { title: t("notFound.title"), body: t("notFound.body") };
    if (variant === "archive") return { title: t("archive.emptyTitle"), body: t("archive.emptyBody") };
    return { title: t("empty.title"), body: t("empty.body") };
}

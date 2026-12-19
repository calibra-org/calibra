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
 * shop. `archive`: a category or tag with no live post yet; a way back to the magazine and its
 * newest posts (`others`, up to three) so the page is never a dead end.
 */
export function EmptyBlog({
    variant = "blog",
    others = [],
}: {
    variant?: "blog" | "archive";
    others?: readonly StorefrontPostCard[];
}) {
    const t = useTranslations("bazaar.blog");
    const archive = variant === "archive";
    const more = archive ? others.slice(0, 3) : [];
    return (
        <div className="flex flex-col gap-16">
            <div className="flex flex-col items-center gap-3 py-12 text-center lg:py-20">
                <span className="mb-2 grid size-14 place-items-center rounded-full bg-muted text-muted-foreground">
                    <Newspaper aria-hidden="true" strokeWidth={1.75} className="size-6" />
                </span>
                <h2 className="font-heading text-article-h3 font-extrabold text-balance text-foreground lg:text-article-h3-lg">
                    {archive ? t("archive.emptyTitle") : t("empty.title")}
                </h2>
                <p className="max-w-sm text-[0.9375rem] leading-7 text-pretty text-muted-foreground">
                    {archive ? t("archive.emptyBody") : t("empty.body")}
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

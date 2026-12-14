import { useLocale, useTranslations } from "next-intl";

import type { StorefrontPost } from "#/lib/data";
import { formatDate, formatNumber } from "#/lib/format";
import { routes } from "#/lib/routes";

import { cn } from "../lib/cn";
import { ShopLink } from "../ui/link";
import { badgeClasses, FOCUS_RING } from "../ui/styles";

/**
 * A post's head: the primary category (a link to its archive), the title (`h1`), the excerpt as a standfirst and the meta
 * line (the author's public name as plain text, the publish date, the last content update when it is
 * a later day, the reading time).
 */
export function PostHeader({ post }: { post: StorefrontPost }) {
    const t = useTranslations("bazaar.blog");
    const locale = useLocale();
    const published = formatDate(post.published_at, locale);
    const updated = post.content_updated_at ? formatDate(post.content_updated_at, locale) : "";
    return (
        <header className="mx-auto flex w-full max-w-[68ch] flex-col gap-3">
            {post.primary_category ? (
                <ShopLink
                    href={routes.blogCategory.generate({ id: post.primary_category.slug })}
                    className={badgeClasses({
                        tone: "accent",
                        size: "sm",
                        className: cn("self-start hover:underline hover:underline-offset-4", FOCUS_RING),
                    })}
                >
                    {post.primary_category.name}
                </ShopLink>
            ) : null}
            <h1 className="text-headline leading-9 font-black text-foreground lg:text-display lg:leading-[1.4]">{post.title}</h1>
            {post.excerpt ? (
                <p className="text-body leading-7 text-muted-foreground lg:text-title-sm lg:leading-8">{post.excerpt}</p>
            ) : null}
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body-sm text-muted-foreground">
                {post.author_name ? (
                    <>
                        <span className="font-medium text-foreground">{t("by", { name: post.author_name })}</span>
                        <span aria-hidden="true">·</span>
                    </>
                ) : null}
                <time dateTime={post.published_at}>{t("published", { date: published })}</time>
                {updated && updated !== published ? (
                    <>
                        <span aria-hidden="true">·</span>
                        <time dateTime={post.content_updated_at!}>{t("updated", { date: updated })}</time>
                    </>
                ) : null}
                <span aria-hidden="true">·</span>
                <span>{t("readingTime", { minutes: formatNumber(post.reading_minutes, locale) })}</span>
            </p>
        </header>
    );
}

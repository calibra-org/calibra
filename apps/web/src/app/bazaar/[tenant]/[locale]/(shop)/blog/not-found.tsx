import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { getPostList } from "#/lib/data";
import { routes } from "#/lib/routes";
import { EmptyBlog } from "#/templates/bazaar/blog/empty-blog";
import { Breadcrumbs, Container } from "#/templates/bazaar/ui/layout";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("errors");
    return { title: t("notFoundTitle"), robots: { index: false } };
}

/**
 * The blog's own 404 (an unknown post, category or tag: the proxy sends every blog miss here): one
 * sentence, the way back to «مجله» and its three newest posts, never the shop's generic page with
 * unrelated products. The newest posts come from the cached first page; an outage leaves them out.
 */
export default async function BlogNotFound() {
    const [list, t] = await Promise.all([getPostList(1).catch(() => null), getTranslations("bazaar.blog")]);
    return (
        <Container className="flex flex-col gap-4 py-6 lg:py-8">
            <Breadcrumbs
                size="meta"
                items={[{ label: t("heading"), href: routes.blog.generate() }, { label: t("notFound.title") }]}
            />
            <EmptyBlog variant="missing" others={list?.data ?? []} />
        </Container>
    );
}

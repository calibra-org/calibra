import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { CatalogView } from "#/components/catalog/catalog-view";
import { LocaleAlternate } from "#/components/layout/locale-alternate";
import { Breadcrumbs, type Crumb } from "#/components/ui/breadcrumbs";
import { readCatalogParams } from "#/lib/catalog-query";
import { type Category, getCategories } from "#/lib/data";
import { Link, redirect } from "#/lib/i18n/navigation";
import { encodedHref, routes } from "#/lib/routes";
import { htmlToText } from "#/lib/sanitize-html";

/** Find a category by its localized slug or (after a language switch) its id. */
async function resolveCategory(ref: string): Promise<{ category: Category; all: Category[] } | null> {
    const all = await getCategories();
    const decoded = decodeURIComponent(ref);
    const category =
        all.find((c) => c.slug === decoded) ?? (/^\d+$/.test(decoded) ? all.find((c) => c.id === Number(decoded)) : undefined);
    return category ? { category, all } : null;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
    const { slug } = await params;
    const resolved = await resolveCategory(slug);
    if (!resolved) return {};
    return {
        title: resolved.category.name ?? undefined,
        description: htmlToText(resolved.category.description).slice(0, 160) || undefined,
    };
}

/** A category page: breadcrumbs, sub-category chips, and the catalog scoped to the category. */
export default async function CategoryPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string; slug: string }>;
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const [{ locale, slug }, raw] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const resolved = await resolveCategory(slug);
    if (!resolved) notFound();
    const { category, all } = resolved;
    if (category.slug && decodeURIComponent(slug) !== category.slug) {
        redirect({ href: encodedHref(routes.category.generate({ slug: category.slug })), locale });
    }

    const trail: Crumb[] = [];
    let cursor: Category | undefined = category;
    while (cursor) {
        trail.unshift({ label: cursor.name ?? "", href: routes.category.generate({ slug: cursor.slug ?? String(cursor.id) }) });
        const parentId: number | null | undefined = cursor.parent_id;
        cursor = parentId ? all.find((c) => c.id === parentId) : undefined;
    }
    const children = all.filter((c) => c.parent_id === category.id);
    const pathname = routes.category.generate({ slug: category.slug ?? String(category.id) });

    return (
        <>
            <LocaleAlternate path={routes.category.generate({ slug: category.id })} />
            <Breadcrumbs items={trail} />
            <CatalogView
                pathname={pathname}
                params={readCatalogParams(raw)}
                fixedCategory={String(category.id)}
                title={category.name}
                above={
                    children.length > 0 ? (
                        <ul className="flex flex-wrap gap-2">
                            {children.map((child) => (
                                <li key={child.id}>
                                    <Link
                                        href={routes.category.generate({ slug: child.slug ?? String(child.id) })}
                                        className="block rounded-full border border-border bg-surface px-4 py-1.5 text-sm font-medium text-foreground transition hover:border-accent hover:text-accent-ink"
                                    >
                                        {child.name}
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    ) : null
                }
            />
        </>
    );
}

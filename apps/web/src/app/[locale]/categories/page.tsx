import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { PageHeader } from "#/components/ui/misc";
import { getCategories } from "#/lib/data";
import { Link } from "#/lib/i18n/navigation";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("common");
    return { title: t("categories") };
}

/** Every category as a two-level directory (roots with their children) — the mobile "Categories" tab. */
export default async function CategoriesPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [t, categories] = await Promise.all([getTranslations("common"), getCategories()]);
    const roots = categories.filter((c) => !c.parent_id);
    return (
        <div>
            <PageHeader title={t("categories")} />
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {roots.map((root) => {
                    const children = categories.filter((c) => c.parent_id === root.id);
                    return (
                        <li key={root.id} className="rounded-(--radius-card) border border-border bg-surface p-5">
                            <Link
                                href={`/category/${encodeURIComponent(root.slug ?? String(root.id))}`}
                                className="text-lg font-extrabold text-foreground hover:text-accent"
                            >
                                {root.name}
                            </Link>
                            {children.length > 0 ? (
                                <ul className="mt-3 flex flex-wrap gap-2">
                                    {children.map((child) => (
                                        <li key={child.id}>
                                            <Link
                                                href={`/category/${encodeURIComponent(child.slug ?? String(child.id))}`}
                                                className="block rounded-full bg-muted px-3 py-1 text-sm text-muted-foreground transition hover:bg-accent-soft hover:text-accent"
                                            >
                                                {child.name}
                                            </Link>
                                        </li>
                                    ))}
                                </ul>
                            ) : null}
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

import { LayoutGrid } from "lucide-react";
import { useTranslations } from "next-intl";

import { Link } from "#/lib/i18n/navigation";

import type { CategoryNode } from "../lib/category-tree";
import { CategoryBrowser } from "../shell/category-browser";
import { EmptyState } from "../ui/feedback";
import { ChevronForward, Container } from "../ui/layout";

/**
 * The category hub. Phones: the two-pane browser filling the screen under the header. Desktop: a
 * grid of root cards listing their children. (Foundation version; the home/categories builder
 * polishes it.)
 */
export function CategoriesView({ tree }: { tree: CategoryNode[] }) {
    const t = useTranslations("bazaar.shell");
    if (tree.length === 0) {
        return (
            <Container className="py-6">
                <EmptyState icon={LayoutGrid} title={t("noCategories")} />
            </Container>
        );
    }
    return (
        <>
            <h1 className="sr-only">{t("categories")}</h1>
            <CategoryBrowser tree={tree} className="h-[calc(100dvh-var(--header-h)-var(--bottom-nav-space))] lg:hidden" />
            <Container className="hidden grid-cols-3 gap-4 py-6 lg:grid xl:grid-cols-4">
                {tree.map((root) => (
                    <section key={root.id} className="rounded-banner border border-divider p-4">
                        <Link
                            href={root.href}
                            className="mb-3 flex items-center justify-between text-title-sm font-bold hover:text-accent-ink"
                        >
                            {root.name}
                            <ChevronForward />
                        </Link>
                        <ul className="flex flex-col gap-2">
                            {root.children.slice(0, 8).map((child) => (
                                <li key={child.id}>
                                    <Link href={child.href} className="text-body text-muted-foreground hover:text-accent-ink">
                                        {child.name}
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </section>
                ))}
            </Container>
        </>
    );
}

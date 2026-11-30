import { LayoutGrid } from "lucide-react";
import { useTranslations } from "next-intl";
import Image from "next/image";

import { Link } from "#/lib/i18n/navigation";

import type { CategoryNode } from "../lib/category-tree";
import { CategoryBrowser } from "../shell/category-browser";
import { ShellHide } from "../shell/shell-hide";
import { EmptyState } from "../ui/feedback";
import { Breadcrumbs, ChevronForward, Container } from "../ui/layout";

/**
 * The category hub. Phones: the two-pane browser filling the screen under the header. Desktop: a
 * grid of root cards (photo, name, "all products") listing their first children.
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
            <Container className="hidden flex-col gap-3 pt-4 lg:flex">
                <Breadcrumbs items={[{ label: t("categories") }]} />
                <h1 className="text-headline font-black text-foreground">{t("categories")}</h1>
            </Container>
            <ShellHide parts={["mobile-footer"]} />
            <h1 className="sr-only lg:hidden">{t("categories")}</h1>
            <CategoryBrowser tree={tree} className="h-[calc(100dvh-var(--header-h)-var(--bottom-nav-space))] lg:hidden" />
            <Container className="hidden grid-cols-3 items-start gap-4 py-4 lg:grid xl:grid-cols-4">
                {tree.map((root) => (
                    <section key={root.id} className="flex flex-col rounded-banner border border-divider bg-surface p-4">
                        <Link href={root.href} className="group mb-3 flex items-center gap-3 rounded-tile">
                            <span className="relative grid size-14 shrink-0 place-items-center overflow-hidden rounded-full bg-accent-soft text-accent-ink ring-1 ring-divider">
                                {root.image ? (
                                    <Image
                                        src={root.image}
                                        alt=""
                                        fill
                                        sizes="56px"
                                        className="object-contain p-1.5 mix-blend-multiply"
                                    />
                                ) : (
                                    <LayoutGrid aria-hidden="true" strokeWidth={1.5} className="size-6" />
                                )}
                            </span>
                            <span className="min-w-0 flex-1 text-title-sm font-bold text-foreground group-hover:text-accent-ink">
                                {root.name}
                            </span>
                            <ChevronForward className="text-muted-foreground" />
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

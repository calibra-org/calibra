import { LayoutGrid } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Image from "next/image";

import { formatNumber } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import type { CategoryNode } from "../lib/category-tree";
import { CategoryBrowser } from "../shell/category-browser";
import { ShellHide } from "../shell/shell-hide";
import { CategoryIcon } from "../ui/category-icon";
import { CollapsibleMore } from "../ui/collapsible-more";
import { EmptyState } from "../ui/feedback";
import { Breadcrumbs, ChevronForward, Container } from "../ui/layout";
import { FOCUS_RING } from "../ui/styles";

/** Children a root card lists before the rest folds behind "+N more" — keeps every card a similar height. */
const VISIBLE_CHILDREN = 5;

/**
 * The category hub. Phones: the two-pane browser filling the screen under the header. Desktop: one
 * equal-height card per root in a 3-up grid (so rows never leave holes): the root's visual (a merchant-uploaded image, else its `CategoryIcon` in the same tinted
 * tile), its name and sub-category count, the first {@link VISIBLE_CHILDREN} sub-categories with
 * "+N more" for the rest, and "all of ‹root›" pinned to the card's foot. No auto-picked product
 * photos: they made odd representatives (a stylus for tablets, batteries for accessories).
 */
export function CategoriesView({ tree }: { tree: CategoryNode[] }) {
    const t = useTranslations("bazaar.shell");
    const locale = useLocale();
    if (tree.length === 0) {
        return (
            <Container className="py-6">
                <EmptyState icon={LayoutGrid} title={t("noCategories")} />
            </Container>
        );
    }
    return (
        <>
            <ShellHide parts={["mobile-footer"]} />
            <h1 className="sr-only lg:hidden">{t("categories")}</h1>
            <CategoryBrowser tree={tree} className="h-[calc(100dvh-var(--header-h)-var(--bottom-nav-space))] lg:hidden" />

            <Container className="hidden flex-col gap-5 py-4 lg:flex">
                <div className="flex flex-col gap-3">
                    <Breadcrumbs items={[{ label: t("categories") }]} />
                    <div className="flex items-baseline gap-3">
                        <h1 className="text-headline font-black text-foreground">{t("categories")}</h1>
                        <p className="text-body-sm text-muted-foreground tabular-nums">
                            {t("hubCount", { count: tree.length, formatted: formatNumber(tree.length, locale) })}
                        </p>
                    </div>
                </div>

                <ul className="grid grid-cols-3 gap-4">
                    {tree.map((root) => (
                        <li key={root.id} className="flex">
                            <RootCard root={root} locale={locale} />
                        </li>
                    ))}
                </ul>
            </Container>
        </>
    );
}

function RootCard({ root, locale }: { root: CategoryNode; locale: string }) {
    const t = useTranslations("bazaar.shell");
    const visible = root.children.slice(0, VISIBLE_CHILDREN);
    const rest = root.children.slice(VISIBLE_CHILDREN);
    const childLink = (child: CategoryNode) => (
        <li key={child.id}>
            <ShopLink
                href={child.href}
                className={cn(
                    "flex items-center gap-2 rounded-control py-1.5 text-body text-muted-foreground transition-colors hover:text-accent-ink",
                    FOCUS_RING,
                )}
            >
                <span className="min-w-0 truncate">{child.name}</span>
            </ShopLink>
        </li>
    );
    return (
        <section
            id={`category-${root.id}`}
            aria-labelledby={`category-${root.id}-title`}
            className="flex w-full scroll-mt-(--sticky-top) flex-col gap-4 rounded-banner border border-divider bg-surface p-5"
        >
            <ShopLink href={root.href} className={cn("group flex items-center gap-4 rounded-tile", FOCUS_RING)}>
                <span className="relative grid size-14 shrink-0 place-items-center overflow-hidden rounded-tile bg-accent-soft text-accent-ink">
                    {root.image ? (
                        <Image src={root.image} alt="" fill sizes="56px" className="object-contain p-1.5 mix-blend-multiply" />
                    ) : (
                        <CategoryIcon node={root} strokeWidth={1.75} className="size-7" />
                    )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span
                        id={`category-${root.id}-title`}
                        className="truncate text-title-sm font-bold text-foreground group-hover:text-accent-ink"
                    >
                        {root.name}
                    </span>
                    <span className="text-body-sm text-muted-foreground tabular-nums">
                        {root.children.length > 0
                            ? t("subcategoryCount", {
                                  count: root.children.length,
                                  formatted: formatNumber(root.children.length, locale),
                              })
                            : t("noSubcategories")}
                    </span>
                </span>
                <ChevronForward className="text-muted-foreground group-hover:text-accent-ink" />
            </ShopLink>

            {visible.length > 0 ? (
                <div className="flex flex-col border-t border-divider pt-3">
                    <ul className="flex flex-col">{visible.map(childLink)}</ul>
                    {rest.length > 0 ? (
                        <CollapsibleMore
                            moreLabel={t("moreCount", { count: rest.length, formatted: formatNumber(rest.length, locale) })}
                            lessLabel={t("showLess")}
                            className="mt-1"
                        >
                            <ul className="flex flex-col">{rest.map(childLink)}</ul>
                        </CollapsibleMore>
                    ) : null}
                </div>
            ) : null}

            <ShopLink
                href={root.href}
                className={cn(
                    "mt-auto inline-flex items-center gap-1 self-start rounded-control text-body-sm font-bold text-accent-ink hover:underline",
                    FOCUS_RING,
                )}
            >
                {t("allOf", { name: root.name })}
                <ChevronForward className="size-3.5" />
            </ShopLink>
        </section>
    );
}

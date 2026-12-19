import { useTranslations } from "next-intl";

import type { StorefrontPostCategoryNode } from "#/lib/data";
import { routes } from "#/lib/routes";

import { LinkTabs } from "../ui/link-tabs";

/** One tab's category: the tree node fields the tabs read. */
export type CategoryTab = Pick<StorefrontPostCategoryNode, "id" | "slug" | "name">;

/**
 * The magazine's sections as an underline tab row (`LinkTabs` editorial): «همه» first, then the
 * top-level categories. `activeId` is the category being shown (its top ancestor on a subcategory's
 * archive); `null` marks «همه». `allHref` points «همه» somewhere else than the magazine (a parent
 * category's archive, when the row lists its subcategories). Renders nothing without categories.
 */
export function CategoryTabs({
    categories,
    activeId = null,
    allHref,
    className,
}: {
    categories: readonly CategoryTab[];
    activeId?: number | null;
    allHref?: string;
    className?: string;
}) {
    const t = useTranslations("bazaar.blog");
    if (categories.length === 0) return null;
    return (
        <LinkTabs
            variant="editorial"
            label={t("categories")}
            active={activeId === null ? "all" : String(activeId)}
            className={className}
            tabs={[
                { value: "all", label: t("all"), href: allHref ?? routes.blog.generate(), count: null },
                ...categories.map((category) => ({
                    value: String(category.id),
                    label: category.name,
                    href: routes.blogCategory.generate({ id: category.slug }),
                    count: null,
                })),
            ]}
        />
    );
}

/** The direct subcategories of category `id` in the public tree (`[]` when it has none or is missing). */
export function childCategories(tree: readonly StorefrontPostCategoryNode[], id: number): CategoryTab[] {
    const stack: StorefrontPostCategoryNode[] = [...tree];
    while (stack.length > 0) {
        const node = stack.pop()!;
        const children = node.children as unknown as StorefrontPostCategoryNode[];
        if (node.id === id) return children;
        stack.push(...children);
    }
    return [];
}

/** The top-level category that holds category `id` (itself when it is top level), or `null` when the tree lacks it. */
export function topCategoryOf(tree: readonly StorefrontPostCategoryNode[], id: number): number | null {
    for (const root of tree) {
        const stack: StorefrontPostCategoryNode[] = [root];
        while (stack.length > 0) {
            const node = stack.pop()!;
            if (node.id === id) return root.id;
            stack.push(...(node.children as unknown as StorefrontPostCategoryNode[]));
        }
    }
    return null;
}

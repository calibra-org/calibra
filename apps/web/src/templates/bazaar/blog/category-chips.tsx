import { useTranslations } from "next-intl";

import type { StorefrontPostCategoryNode } from "#/lib/data";
import { routes } from "#/lib/routes";

import { ChipLink } from "../ui/chip";

import { CHIPS_NAV, CHIPS_ROW } from "./frame";

/** One chip's category: the tree node fields the chips read. */
export type CategoryChip = Pick<StorefrontPostCategoryNode, "id" | "slug" | "name">;

/**
 * The blog's categories as a row of chips that scrolls sideways on a phone: «همهٔ نوشته‌ها» first,
 * then `categories` (the top level on the index, a category's subcategories on its archive). The
 * chip of the page being shown is marked current. Renders nothing without categories.
 */
export function CategoryChips({
    categories,
    activeId = null,
}: {
    categories: readonly CategoryChip[];
    /** The category whose archive this is (`null` on the index). */
    activeId?: number | null;
}) {
    const t = useTranslations("bazaar.blog");
    if (categories.length === 0) return null;
    return (
        <nav aria-label={t("categories")} className={CHIPS_NAV}>
            <ul className={CHIPS_ROW}>
                <li>
                    <ChipLink href={routes.blog.generate()} active={activeId === null}>
                        {t("allPosts")}
                    </ChipLink>
                </li>
                {categories.map((category) => (
                    <li key={category.id}>
                        <ChipLink href={routes.blogCategory.generate({ id: category.slug })} active={category.id === activeId}>
                            {category.name}
                        </ChipLink>
                    </li>
                ))}
            </ul>
        </nav>
    );
}

/** The direct subcategories of category `id` in the public tree (`[]` when it has none or is missing). */
export function childCategories(tree: readonly StorefrontPostCategoryNode[], id: number): CategoryChip[] {
    const stack: StorefrontPostCategoryNode[] = [...tree];
    while (stack.length > 0) {
        const node = stack.pop()!;
        const children = node.children as unknown as StorefrontPostCategoryNode[];
        if (node.id === id) return children;
        stack.push(...children);
    }
    return [];
}

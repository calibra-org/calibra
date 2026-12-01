import { foldSearchText } from "@calibra/links";
import { type DesignTarget, formatDesignTarget } from "@calibra/shared/composer-target";

import type { PageSummary } from "../state/store";

/**
 * The page switcher's list, pure: the template's fixed pages ("Store pages"), then the merchant's
 * content pages ("Your pages"), filtered by a Persian-aware search over the title (both languages)
 * and the slug. The search box appears only once there are more than {@link SEARCH_FROM} pages.
 */
export const SEARCH_FROM = 8;

export interface SwitcherItem {
    value: string;
    target: DesignTarget;
    label: string;
    /** A content page's status dot and unpublished-changes dot. */
    status: PageSummary["display_status"] | null;
    unpublished: boolean;
}

export function pageLabel(page: Pick<PageSummary, "title" | "slug">, locale: string): string {
    const title = locale === "en" ? page.title.en?.trim() || page.title.fa : page.title.fa;
    return title?.trim() || page.slug;
}

export function switcherGroups(input: {
    fixed: { key: string; label: string }[];
    pages: readonly PageSummary[];
    locale: string;
    query: string;
}): { fixed: SwitcherItem[]; pages: SwitcherItem[] } {
    const needle = foldSearchText(input.query.trim());
    const matches = (...texts: (string | undefined)[]) =>
        needle === "" || texts.some((text) => text !== undefined && foldSearchText(text).includes(needle));
    const fixed = input.fixed
        .filter((page) => matches(page.label))
        .map((page) => {
            const target: DesignTarget = { kind: "fixed", key: page.key as "home" };
            return { value: formatDesignTarget(target), target, label: page.label, status: null, unpublished: false };
        });
    const pages = input.pages
        .filter((page) => page.display_status !== "trashed" && matches(page.title.fa, page.title.en, page.slug))
        .map((page) => {
            const target: DesignTarget = { kind: "page", id: page.id };
            return {
                value: formatDesignTarget(target),
                target,
                label: pageLabel(page, input.locale),
                status: page.display_status,
                /** A page never published is all draft: its "draft" status already says it, no second badge. */
                unpublished: page.has_unpublished_changes && page.display_status !== "draft",
            };
        });
    return { fixed, pages };
}

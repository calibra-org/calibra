import { LUCIDE_ICON_CATEGORY_MEMBERS_JSON, LUCIDE_ICON_CATEGORY_META, LUCIDE_ICON_TAGS_JSON } from "../lucide-icon-categories";

import { buildIconCatalogue, type IconCatalogue } from "./catalogue";
import { LUCIDE_ICON_KEYWORDS_FA } from "./keywords-fa";
import type { FoldText } from "./search";

/**
 * The lucide catalogue bound to its generated data (`pnpm icons:sync`): ~2,150 icons in 45
 * categories, with lucide's tags and the curated Persian keywords. Heavy (the tags), so reach it
 * only from a lazily loaded chunk — the admin's `IconPicker` module — never from a page's static graph.
 */
const cached = new WeakMap<FoldText, IconCatalogue>();

/** The catalogue, parsed once per `fold` function. */
export function lucideIconCatalogue(fold: FoldText): IconCatalogue {
    let catalogue = cached.get(fold);
    if (!catalogue) {
        catalogue = buildIconCatalogue({
            meta: LUCIDE_ICON_CATEGORY_META,
            members: JSON.parse(LUCIDE_ICON_CATEGORY_MEMBERS_JSON) as Record<string, string[]>,
            tags: JSON.parse(LUCIDE_ICON_TAGS_JSON) as Record<string, string[]>,
            keywords: LUCIDE_ICON_KEYWORDS_FA,
            fold,
        });
        cached.set(fold, catalogue);
    }
    return catalogue;
}

export { LUCIDE_ICON_CATEGORIES_VERSION } from "../lucide-icon-categories";

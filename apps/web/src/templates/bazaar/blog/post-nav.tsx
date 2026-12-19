import { useTranslations } from "next-intl";

import type { StorefrontPost } from "#/lib/data";

import { PostTextCard } from "./post-card";

/**
 * The posts published just before and just after this one: «نوشتهٔ قبلی» (older) at the start,
 * «نوشتهٔ بعدی» (newer) at the end, each a muted text tile. A lone neighbour keeps its own side.
 */
export function PostNav({ prev, next }: { prev: StorefrontPost["prev"]; next: StorefrontPost["next"] }) {
    const t = useTranslations("bazaar.blog");
    if (!prev && !next) return null;
    return (
        <nav aria-label={t("postNav")} className="grid gap-4 sm:grid-cols-2">
            {prev ? <PostTextCard post={prev} label={t("prev")} side="start" rel="prev" /> : <span className="hidden sm:block" />}
            {next ? <PostTextCard post={next} label={t("next")} side="end" rel="next" /> : null}
        </nav>
    );
}

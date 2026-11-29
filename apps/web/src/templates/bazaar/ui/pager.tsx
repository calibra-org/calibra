import { useLocale, useTranslations } from "next-intl";

import { formatNumber } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

import { ButtonLink } from "./button";
import { ChevronBack, ChevronForward } from "./layout";

/**
 * Previous / "page X of Y" / next for paginated server lists (orders, returns, reviews, a list's
 * items). Server-safe; renders nothing for a single page. `hrefFor(page)` builds each link so the
 * caller keeps its other query params.
 */
export function Pager({
    page,
    lastPage,
    hrefFor,
    className,
}: {
    page: number;
    lastPage: number;
    hrefFor: (page: number) => string;
    className?: string;
}) {
    const t = useTranslations("bazaar.common");
    const locale = useLocale();
    if (lastPage <= 1) return null;
    return (
        <nav aria-label={t("pagination")} className={cn("flex items-center justify-center gap-3 pt-2", className)}>
            {page > 1 ? (
                <ButtonLink href={hrefFor(page - 1)} variant="outline" size="sm" rel="prev">
                    <ChevronBack />
                    {t("previous")}
                </ButtonLink>
            ) : null}
            <span className="text-body-sm text-muted-foreground tabular-nums">
                {t("pageOf", { page: formatNumber(page, locale), total: formatNumber(lastPage, locale) })}
            </span>
            {page < lastPage ? (
                <ButtonLink href={hrefFor(page + 1)} variant="outline" size="sm" rel="next">
                    {t("next")}
                    <ChevronForward />
                </ButtonLink>
            ) : null}
        </nav>
    );
}

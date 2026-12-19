import { useLocale, useTranslations } from "next-intl";

import { formatNumber } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";
import { pagerItems } from "#/templates/bazaar/lib/pager";

import { ButtonLink } from "./button";
import { ChevronBack, ChevronForward } from "./layout";
import { ShopLink } from "./link";
import { FOCUS_RING, PRESSABLE } from "./styles";

/**
 * Previous / "page X of Y" / next for paginated server lists (orders, returns, reviews, a list's
 * items). Server-safe; renders nothing for a single page. `hrefFor(page)` builds each link so the
 * caller keeps its other query params.
 *
 * `numbers` lists the pages instead of "page X of Y" (the blog): the first and last, the current
 * one and its neighbours, «…» for the gaps; the current page is marked `aria-current`. Previous and
 * next keep their labels from `sm` and are icon buttons below it, so the row fits a phone.
 */
export function Pager({
    page,
    lastPage,
    hrefFor,
    numbers = false,
    className,
}: {
    page: number;
    lastPage: number;
    hrefFor: (page: number) => string;
    numbers?: boolean;
    className?: string;
}) {
    const t = useTranslations("bazaar.common");
    const locale = useLocale();
    if (lastPage <= 1) return null;
    if (numbers) {
        const step = cn(
            "inline-flex h-10 items-center gap-1 rounded-control px-2.5 text-[0.9375rem] font-bold text-foreground transition-colors hover:bg-muted sm:px-3",
            PRESSABLE.control,
            FOCUS_RING,
        );
        const disabled = "pointer-events-none text-muted-foreground/40";
        return (
            <nav aria-label={t("pagination")} className={cn("flex items-center justify-center gap-1 sm:gap-2", className)}>
                {page > 1 ? (
                    <ShopLink href={hrefFor(page - 1)} rel="prev" className={step}>
                        <ChevronBack />
                        <span className="max-sm:sr-only">{t("previous")}</span>
                    </ShopLink>
                ) : (
                    <span aria-hidden="true" className={cn(step, disabled)}>
                        <ChevronBack />
                        <span className="max-sm:hidden">{t("previous")}</span>
                    </span>
                )}
                <ol className="flex items-center gap-1">
                    {pagerItems(page, lastPage).map((item) =>
                        item.kind === "gap" ? (
                            <li
                                key={item.key}
                                aria-hidden="true"
                                className="grid size-10 place-items-center text-muted-foreground"
                            >
                                …
                            </li>
                        ) : (
                            <li key={item.page}>
                                {item.page === page ? (
                                    <span
                                        aria-current="page"
                                        className="grid size-10 place-items-center rounded-control bg-foreground text-[0.9375rem] font-bold text-background tabular-nums"
                                    >
                                        {formatNumber(item.page, locale)}
                                    </span>
                                ) : (
                                    <ShopLink
                                        href={hrefFor(item.page)}
                                        aria-label={t("pageN", { page: formatNumber(item.page, locale) })}
                                        className={cn(
                                            "grid size-10 place-items-center rounded-control text-[0.9375rem] font-medium text-foreground tabular-nums transition-colors hover:bg-muted",
                                            PRESSABLE.control,
                                            FOCUS_RING,
                                        )}
                                    >
                                        {formatNumber(item.page, locale)}
                                    </ShopLink>
                                )}
                            </li>
                        ),
                    )}
                </ol>
                {page < lastPage ? (
                    <ShopLink href={hrefFor(page + 1)} rel="next" className={step}>
                        <span className="max-sm:sr-only">{t("next")}</span>
                        <ChevronForward />
                    </ShopLink>
                ) : (
                    <span aria-hidden="true" className={cn(step, disabled)}>
                        <span className="max-sm:hidden">{t("next")}</span>
                        <ChevronForward />
                    </span>
                )}
            </nav>
        );
    }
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

"use client";

import { Clock, X } from "lucide-react";
import { useTranslations } from "next-intl";

import { useRecentSearches } from "#/lib/client/use-recent-searches";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { searchHref } from "../shell/use-search-controller";
import { chipClasses, FOCUS_RING } from "../ui/styles";

/**
 * The shopper's recent searches as chips (from this browser only), with "clear". Renders nothing
 * until there are some, and nothing on the server (the list lives in localStorage), so it never
 * reserves space it might not fill.
 */
export function RecentSearches({ className }: { className?: string }) {
    const t = useTranslations("bazaar.shell");
    const tc = useTranslations("bazaar.catalog");
    const recents = useRecentSearches();
    if (recents.items.length === 0) return null;
    return (
        <section aria-labelledby="recent-searches" className={cn("flex flex-col gap-2", className)}>
            <div className="flex items-center justify-between gap-2">
                <h2 id="recent-searches" className="flex items-center gap-2 text-body font-bold text-foreground">
                    <Clock aria-hidden="true" className="size-4 text-muted-foreground" />
                    {t("recentSearches")}
                </h2>
                <button
                    type="button"
                    onClick={recents.clear}
                    className={cn("rounded-control px-1 text-body-sm font-medium text-danger-ink", FOCUS_RING)}
                >
                    {t("clearRecent")}
                </button>
            </div>
            <ul className="flex flex-wrap gap-2">
                {recents.items.map((item) => (
                    <li key={item} className={chipClasses({ className: "gap-0.5 pe-1" })}>
                        <ShopLink href={searchHref(item)} className={cn("rounded-control px-0.5", FOCUS_RING)}>
                            <bdi>{item}</bdi>
                        </ShopLink>
                        <button
                            type="button"
                            aria-label={tc("removeRecent", { q: item })}
                            onClick={() => recents.remove(item)}
                            className={cn(
                                "grid size-6 place-items-center rounded-full text-muted-foreground hover:bg-border",
                                FOCUS_RING,
                            )}
                        >
                            <X aria-hidden="true" className="size-3.5" />
                        </button>
                    </li>
                ))}
            </ul>
        </section>
    );
}

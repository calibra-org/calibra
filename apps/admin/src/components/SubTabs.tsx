"use client";

import { useTranslations } from "next-intl";

import { Link, usePathname } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { cn } from "#/lib/utils";

export interface SubTab {
    href: string;
    labelKey: string;
    /** Light only on this exact path, not below it (a section's index tab, `/ai` beside `/ai/activity`). */
    exact?: boolean;
}

/** The Shipping section's sub-routes. */
export const SHIPPING_TABS: SubTab[] = [
    { href: routes.shipping.zones.generate(), labelKey: "zones" },
    { href: routes.shipping.methods.generate(), labelKey: "methods" },
];

interface SubTabsProps {
    namespace: string;
    tabs: SubTab[];
}

/**
 * Link-based tab strip for sub-routes (tax, shipping). Each tab is a real route, so deep-links work
 * and SSR is preserved. Active state is derived from `usePathname()` with a prefix match, announced
 * with `aria-current="page"`. Styled as the page-level underline tabs (spec §6.2): `h-9 text-ui`
 * triggers over a full-width hairline, the active one in `text-foreground` with a 2px underline.
 */
export function SubTabs({ namespace, tabs }: SubTabsProps) {
    const t = useTranslations(namespace);
    const pathname = usePathname();
    return (
        <nav className="flex w-full max-w-full items-center gap-4 overflow-x-auto overflow-y-hidden border-border border-b text-muted-foreground text-ui [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {tabs.map((tab) => {
                const active = pathname === tab.href || (tab.exact !== true && pathname.startsWith(`${tab.href}/`));
                return (
                    <Link
                        key={tab.href}
                        href={tab.href as never}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                            "relative inline-flex h-9 shrink-0 items-center justify-center whitespace-nowrap font-medium outline-none",
                            "transition-colors duration-150 hover:duration-0 motion-reduce:transition-none",
                            "focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2",
                            "after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full",
                            active ? "text-foreground after:bg-foreground" : "hover:text-foreground",
                        )}
                    >
                        {t(tab.labelKey as Parameters<typeof t>[0])}
                    </Link>
                );
            })}
        </nav>
    );
}

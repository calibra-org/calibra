"use client";

import { useTranslations } from "next-intl";

import { Link, usePathname } from "#/lib/i18n/navigation";
import { cn } from "#/lib/utils";

export interface SubTab {
    href: string;
    labelKey: string;
}

interface SubTabsProps {
    namespace: string;
    tabs: SubTab[];
}

/**
 * Link-based tab strip for sub-routes (settings, tax, shipping). Each tab is a real route, so
 * deep-links work and SSR is preserved. Active state is derived from `usePathname()` with a
 * prefix match, announced with `aria-current="page"`. Keyboard focus shows the token ring rather
 * than the browser outline.
 */
export function SubTabs({ namespace, tabs }: SubTabsProps) {
    const t = useTranslations(namespace);
    const pathname = usePathname();
    return (
        <nav className="flex w-fit max-w-full items-center gap-1 overflow-x-auto overflow-y-hidden rounded-lg bg-muted p-1 text-muted-foreground text-sm [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {tabs.map((tab) => {
                const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
                return (
                    <Link
                        key={tab.href}
                        href={tab.href as never}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                            "inline-flex h-7 shrink-0 items-center justify-center whitespace-nowrap rounded-md px-3 font-medium outline-none",
                            "transition-[color,background-color,box-shadow] duration-(--duration-fast) ease-out motion-reduce:transition-none",
                            "focus-visible:ring-2 focus-visible:ring-ring/50",
                            active
                                ? "bg-background text-foreground shadow-sm dark:bg-accent"
                                : "hover:bg-background/60 hover:text-foreground dark:hover:bg-accent/60",
                        )}
                    >
                        {t(tab.labelKey as Parameters<typeof t>[0])}
                    </Link>
                );
            })}
        </nav>
    );
}

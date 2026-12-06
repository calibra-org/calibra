"use client";

import { useTranslations } from "next-intl";

import { IntentLink } from "#/components/nav/intent-link";
import { useOverflowStrip } from "#/components/nav/overflow-fade";
import { pathMatches } from "#/components/nav/settings-tabs";
import { useGatedNav } from "#/components/nav/use-gated-nav";
import { usePathname } from "#/lib/i18n/navigation";
import { cn } from "#/lib/utils";

/**
 * The in-page settings rail (spec §6.11.10): a vertical list from `xl`, a horizontally scrolling strip
 * with edge fades below it. Its active tab wears the sidebar's active anatomy (the raised neutral pill
 * and a violet icon), so every vertical nav in the admin marks "you are here" the same way.
 */
export function SettingsNav() {
    const tGroups = useTranslations("Settings.groups");
    const tNav = useTranslations("Settings");
    const pathname = usePathname();
    const { settingsTabs } = useGatedNav();
    const activeMatch = settingsTabs.find(({ match }) => pathMatches(pathname, match))?.match;
    const { stripRef, activeRef, style } = useOverflowStrip<HTMLElement>(activeMatch);

    return (
        <nav
            ref={stripRef}
            style={style}
            aria-label={tNav("groupsNav")}
            className="-mx-1 flex gap-0.5 overflow-x-auto px-1 py-px text-ui [scrollbar-width:none] xl:mx-0 xl:flex-col xl:overflow-visible xl:px-0 [&::-webkit-scrollbar]:hidden"
        >
            {settingsTabs.map(({ href, match, labelKey, icon: Icon }) => {
                const active = match === activeMatch;
                return (
                    <IntentLink
                        key={href}
                        ref={active ? activeRef : undefined}
                        href={href as never}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                            "group/tab flex h-7 shrink-0 items-center gap-2 whitespace-nowrap rounded-md px-2 font-medium outline-none pointer-coarse:h-9",
                            "transition-colors duration-150 hover:duration-0 motion-reduce:transition-none",
                            "focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2",
                            active
                                ? "bg-sidebar-accent text-sidebar-accent-foreground shadow-xs"
                                : "text-muted-foreground hover:bg-accent hover:text-foreground active:bg-pressed",
                        )}
                    >
                        <Icon
                            className={cn(
                                "size-4 shrink-0 stroke-[1.75]",
                                active ? "text-selected-foreground" : "text-faint group-hover/tab:text-muted-foreground",
                            )}
                            aria-hidden="true"
                        />
                        <span>{tGroups(labelKey)}</span>
                    </IntentLink>
                );
            })}
        </nav>
    );
}

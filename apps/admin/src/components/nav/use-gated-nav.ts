"use client";

import { useMemo } from "react";

import { filterByCapability } from "#/lib/shop/capabilities";
import { useShopOptional } from "#/lib/shop/shop-context";

import { ANALYTICS_REPORTS, NAV_FOOTER, NAV_GROUPS, NAV_TOP, type NavGroup, type NavLink, type NavTopLink } from "./nav-config";
import { SETTINGS_TABS, type SettingsTab } from "./settings-tabs";

/**
 * The navigation a member's role may see (`docs/multi-workspace.md` §5.2.7): every link or tab that
 * names a `capability` the membership lacks is dropped, and a group left empty disappears. The
 * capabilities come from `GET /admin/membership` through the shop shell; nothing here restates the
 * role matrix. Outside a shop shell (tests, the design-system pages) nothing is filtered.
 */
export function useGatedNav(): {
    top: readonly NavTopLink[];
    groups: readonly NavGroup[];
    footer: readonly NavTopLink[];
    settingsTabs: readonly SettingsTab[];
    links: readonly NavLink[];
} {
    const capabilities = useShopOptional()?.capabilities;
    return useMemo(() => {
        if (capabilities === undefined) {
            return {
                top: NAV_TOP,
                groups: NAV_GROUPS,
                footer: NAV_FOOTER,
                settingsTabs: SETTINGS_TABS,
                links: allLinks(NAV_GROUPS),
            };
        }
        const groups = NAV_GROUPS.map((group) => ({
            ...group,
            children: filterByCapability(group.children, capabilities),
        })).filter((group) => group.children.length > 0);
        return {
            top: filterByCapability(NAV_TOP, capabilities),
            groups,
            footer: filterByCapability(NAV_FOOTER, capabilities),
            settingsTabs: filterByCapability(SETTINGS_TABS, capabilities),
            links: allLinks(groups),
        };
    }, [capabilities]);
}

function allLinks(groups: readonly NavGroup[]): NavLink[] {
    return [...NAV_TOP, ...groups.flatMap((group) => group.children), ...NAV_FOOTER, ...ANALYTICS_REPORTS];
}

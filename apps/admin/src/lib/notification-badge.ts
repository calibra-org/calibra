import type { Locale } from "@calibra/shared/i18n";

import { formatNumber } from "#/lib/format";

/** The largest count the bell's badge spells out; anything above shows as `9+`. */
export const BADGE_CAP = 9;

/**
 * The bell badge's text in the viewer's digits: `null` when nothing is unread (no badge), the count
 * up to {@link BADGE_CAP}, else `9+` (`۹+` in Persian). Capping at one digit keeps the badge a fixed
 * small pill that always fits the icon button; the exact count lives in the accessible label and
 * the popover header.
 */
export function formatBadgeCount(count: number, locale: Locale): string | null {
    if (!Number.isFinite(count) || count <= 0) return null;
    if (count > BADGE_CAP) return `${formatNumber(BADGE_CAP, locale)}+`;
    return formatNumber(Math.floor(count), locale);
}

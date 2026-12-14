import { formatNumber } from "#/lib/format";

/**
 * The carousel's per-slide names ("Slide ۲ of ۵"), with both numbers in the locale's digits. Lives
 * outside the client `carousel.tsx` so server components can build the list and hand it over.
 *
 * ```ts
 * slideLabels(items.length, (index, count) => t("imageOf", { index, count }), locale);
 * ```
 */
export function slideLabels(count: number, name: (index: string, count: string) => string, locale: string): string[] {
    const total = formatNumber(count, locale);
    return Array.from({ length: count }, (_, index) => name(formatNumber(index + 1, locale), total));
}

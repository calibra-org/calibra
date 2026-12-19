import { formatNumber } from "#/lib/format";

/** Persian ordinal words for the first ten ranks («اول» … «دهم»). */
const PERSIAN_ORDINALS = ["اول", "دوم", "سوم", "چهارم", "پنجم", "ششم", "هفتم", "هشتم", "نهم", "دهم"];

/**
 * A rank as the word a reader expects after «انتخاب»: «اول», «دوم», … «دهم», then «۱۱ام» in Persian
 * digits; in English the number itself (the copy reads «Pick #2»).
 */
export function rankOrdinal(rank: number, locale: string): string {
    if (locale === "fa") return PERSIAN_ORDINALS[rank - 1] ?? `${formatNumber(rank, locale)}ام`;
    return formatNumber(rank, locale);
}

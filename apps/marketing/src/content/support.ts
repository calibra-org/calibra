import { toEnglishDigits } from "@raayti/shared/digits";

import { messengerBase } from "#/lib/site";

/**
 * The support channels (PLAN §6 owner input #8). Every field stays `null` until the owner supplies
 * the real value; while `phone` is `null` the support section is not rendered, the footer has no
 * «پشتیبانی» column and the lead form's success line has no Bale nudge (PLAN §3.1 rows 11, 14 and
 * «lead»). Never put a placeholder number here: the page would publish it.
 */
export interface SupportContent {
    /** The landline as it should read, e.g. `۰۲۱ ۱۲۳۴ ۵۶۷۸`; its `tel:` link is derived from it. */
    phone: string | null;
    /** Bale username without the `@`. */
    bale: string | null;
    /** Telegram username without the `@`. */
    telegram: string | null;
}

export const support: SupportContent = {
    phone: null,
    bale: null,
    telegram: null,
};

export interface SupportChannel {
    key: "phone" | "bale" | "telegram";
    /** What the tile shows: the number or the `@handle`, always isolated left to right. */
    display: string;
    href: string;
}

/**
 * A `tel:` link built from the displayed number, so the two can never disagree (the competitor bug
 * PLAN §3.1 row 11 names): Persian digits become Latin, a leading `+` survives, every separator goes.
 */
export function telHref(display: string): string {
    const latin = toEnglishDigits(display).trim();
    const plus = latin.startsWith("+") ? "+" : "";
    return `tel:${plus}${latin.replace(/\D/g, "")}`;
}

/** The channels that exist, in the order the section and the footer list them. */
export function supportChannels(content: SupportContent = support): SupportChannel[] {
    const channels: SupportChannel[] = [];
    if (content.phone) channels.push({ key: "phone", display: content.phone, href: telHref(content.phone) });
    if (content.bale) channels.push({ key: "bale", display: `@${content.bale}`, href: `${messengerBase.bale}${content.bale}` });
    if (content.telegram) {
        channels.push({ key: "telegram", display: `@${content.telegram}`, href: `${messengerBase.telegram}${content.telegram}` });
    }
    return channels;
}

/** The section renders only with a real phone number (PLAN §3.1 row 11). */
export const supportPublished = (content: SupportContent = support) => content.phone !== null;

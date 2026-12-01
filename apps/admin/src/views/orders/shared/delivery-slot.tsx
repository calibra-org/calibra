import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { Timer } from "#/icons";
import { formatWithPattern } from "#/lib/format";
import type { AdminOrderDeliverySlot } from "#/lib/types";
import { cn } from "#/lib/utils";

import { localDigits } from "./address-parts";

/** The slot's day — "شنبه ۱۵ آذر" (Jalali) under `fa`, "Saturday, Dec 5" under `en`. */
export function formatSlotDay(date: string, locale: Locale, pattern: "long" | "short" = "long"): string {
    /** Noon local time keeps the calendar day stable whatever the browser's offset. */
    const day = new Date(`${date}T12:00:00`);
    if (locale === "fa") return formatWithPattern(day, pattern === "long" ? "EEEE d MMMM" : "d MMMM", locale);
    return formatWithPattern(day, pattern === "long" ? "EEEE, MMM d" : "MMM d", locale);
}

/** The window — "۰۹:۰۰–۱۳:۰۰" (Persian digits under `fa`). Always rendered LTR by the callers. */
export function formatSlotWindow(slot: Pick<AdminOrderDeliverySlot, "startsAt" | "endsAt">, locale: Locale): string {
    return localDigits(`${slot.startsAt}–${slot.endsAt}`, locale);
}

/** Day + window in one line, e.g. for the packing slip and the preview sheet. */
export function formatDeliverySlot(slot: AdminOrderDeliverySlot, locale: Locale): string {
    return `${formatSlotDay(slot.date, locale)} · ${formatSlotWindow(slot, locale)}`;
}

/**
 * Compact "deliver on" chip for list rows and cards: a timer icon, the short day and the window.
 * Renders nothing for orders without a slot, so callers can drop it in unconditionally.
 */
export function DeliverySlotChip({
    slot,
    className,
    short = true,
}: {
    slot: AdminOrderDeliverySlot | null;
    className?: string;
    short?: boolean;
}) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Orders.deliverySlot");
    if (!slot) return null;
    return (
        <span
            className={cn(
                "inline-flex items-center gap-1 whitespace-nowrap rounded-md border bg-muted/40 px-1.5 py-0.5 text-foreground text-meta",
                className,
            )}
            title={t("tooltip", { slot: formatDeliverySlot(slot, locale) })}
        >
            <Timer className="size-3.5 text-muted-foreground" aria-hidden="true" />
            <span className="sr-only">{t("label")}: </span>
            <span>{formatSlotDay(slot.date, locale, short ? "short" : "long")}</span>
            <bdi dir="ltr" className="tabular-nums">
                {formatSlotWindow(slot, locale)}
            </bdi>
        </span>
    );
}

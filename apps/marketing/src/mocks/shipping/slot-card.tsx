import type { CSSProperties } from "react";

import { HeroIcon } from "#/hero/hero-icon";
import { num } from "#/mocks/dashboard-format";
import { RIAL_PER_TOMAN, slotDayDefault, slotDayPicked, slotDays, slotWindowPicked, slotWindows } from "#/mocks/demo-shop";
import { storefrontString } from "#/mocks/storefront-card/storefront-strings";

import { WINDOW_STAGGER_MS } from "./beats";

/** «۱۸ آذر», the day card's date line (`dayCardLabel` in Persian: day, then the month's name). */
const dayMonth = (day: number) => `${num(day)} آذر`;

/** «شنبه ۱۸ آذر», the windows heading's day (`dayCardLabel(...).full`). */
const fullDay = (index: number) => `${slotDays[index]?.weekday ?? ""} ${dayMonth(slotDays[index]?.day ?? 0)}`;

/** A day's price chip: the "from" price, digits only (the unit would not fit a 64px card), or why it is closed. */
function dayChip(index: number): string {
    const day = slotDays[index];
    if (day?.reason !== undefined) return storefrontString(`delivery.reasons.${day.reason}`);
    return num((day?.price ?? 0) / RIAL_PER_TOMAN);
}

/** A closed day's chip on a phone, where «ظرفیت تکمیل» would not fit a 62px card: just «تکمیل». */
const SHORT_REASON: Readonly<Record<string, string>> = { full: "تکمیل" };

/** What a window says at its end on the picked day: seats left when few, or why it is closed. */
function windowNote(index: number): string | undefined {
    const window = slotWindows[index];
    if (window?.reason !== undefined) return storefrontString(`delivery.reasons.${window.reason}`);
    if (window?.remaining !== undefined) return storefrontString("delivery.remaining", { count: num(window.remaining) });
    return undefined;
}

/**
 * Chapter 3's floating card: the storefront's delivery-time picker at checkout
 * (`apps/web/src/templates/bazaar/checkout/slot-picker.tsx`) in the shop's own look, not the
 * admin's. Five Jalali day cards (weekday, date, the day's "from" price or why it is closed: one
 * fully booked, one the weekly holiday), then the chosen day's time windows as radio rows. The
 * script moves the choice from Thursday to Saturday, the windows re-enter and the noon one is
 * booked (`beats.ts`, `shipping.css`).
 *
 * Every card is one element: the weekday comes from `data-weekday` and the chip is its only child.
 * Under 768 this card is the chapter's single card (`mobileFocus="float"`): the day cards tighten
 * and a closed chip shows its short reason (`data-short`) so all five fit a 390 phone.
 */
export function SlotCard() {
    return (
        <div data-admin-mock="" className="slot flex w-[420px] flex-col gap-4 p-5 max-md:w-full max-md:p-4">
            <p className="font-semibold text-[15px] text-foreground">{storefrontString("delivery.title")}</p>
            <div className="grid grid-cols-[repeat(5,minmax(0,1fr))] gap-1.5 max-md:gap-1">
                {slotDays.map((day, index) => (
                    <span
                        key={day.day}
                        className="slot-day"
                        data-weekday={day.weekday}
                        data-closed={day.reason === undefined ? undefined : ""}
                        data-slot={index === slotDayDefault ? "default" : index === slotDayPicked ? "picked" : undefined}
                    >
                        {dayMonth(day.day)}
                        <span className="slot-chip" data-short={day.reason === undefined ? undefined : SHORT_REASON[day.reason]}>
                            {dayChip(index)}
                        </span>
                    </span>
                ))}
            </div>
            <p className="flex items-center gap-2 font-semibold text-[13px] text-foreground">
                <HeroIcon name="clock" className="size-4 text-muted-foreground" />
                <span className="grid">
                    <span className="slot-head-before col-start-1 row-start-1">
                        {storefrontString("delivery.chooseWindow", { day: fullDay(slotDayDefault) })}
                    </span>
                    <span className="slot-head-after col-start-1 row-start-1">
                        {storefrontString("delivery.chooseWindow", { day: fullDay(slotDayPicked) })}
                    </span>
                </span>
            </p>
            <div className="flex flex-col gap-2">
                {slotWindows.map((window, index) => {
                    const note = windowNote(index);
                    return (
                        <span
                            key={window.from}
                            className="slot-window"
                            style={{ "--i": index, "--stagger": `${WINDOW_STAGGER_MS}ms` } as CSSProperties}
                            data-full={window.reason === undefined ? undefined : ""}
                            data-picked={index === slotWindowPicked ? "" : undefined}
                        >
                            {`ساعت ${num(window.from)} تا ${num(window.to)}`}
                            {note === undefined ? null : <span className="slot-note">{note}</span>}
                        </span>
                    );
                })}
            </div>
        </div>
    );
}

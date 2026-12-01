"use client";

import { cn } from "@calibra/shared";
import { formatTime, formatTimeValue, localizeDigits, minuteSteps, parseTime, timeValueToParts } from "@calibra/shared/date-time";
import { useId, useState } from "react";

import { Input } from "../input";

export interface TimeSelectProps {
    /** `HH:MM` (24h), or `null`. */
    value: string | null;
    onChange: (next: string | null) => void;
    locale: string;
    /** Offer `24:00` ("end of day") — for window ends that run to midnight. */
    allowEndOfDay?: boolean;
    /** Minute chips every `minuteStep` minutes (typing reaches any minute). Default 5. */
    minuteStep?: number;
    labels: { time: string; hour: string; minute: string; placeholder: string; invalid: string; endOfDay: string };
    className?: string;
}

const CHIP =
    "grid h-8 place-items-center rounded-md text-sm tabular-nums outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50";

/**
 * 24-hour time entry in two ways at once: a typed field that forgives how people type (`۱۴:۳۰`,
 * `1430`, `9`) and hour + minute chip grids for pointer users. Persian digits under `fa`; the value
 * is always ASCII `HH:MM`. Never a native `type="time"` (AM/PM and the browser's own locale).
 */
export function TimeSelect({
    value,
    onChange,
    locale,
    allowEndOfDay = false,
    minuteStep = 5,
    labels,
    className,
}: TimeSelectProps) {
    const id = useId();
    const parts = timeValueToParts(value, { allowEndOfDay });
    const [draft, setDraft] = useState<string | null>(null);
    const shown = draft ?? (value ? formatTime(value, locale) : "");
    const draftInvalid = draft !== null && draft.trim() !== "" && parseTime(draft, { allowEndOfDay }) === null;
    const endOfDay = value === "24:00";

    function commitDraft(text: string) {
        const parsed = parseTime(text, { allowEndOfDay });
        if (parsed !== null) onChange(formatTimeValue(parsed));
        else if (text.trim() === "") onChange(null);
    }

    function pickHour(hour: number) {
        setDraft(null);
        onChange(formatTimeValue({ hour, minute: endOfDay ? 0 : (parts?.minute ?? 0) }));
    }

    function pickMinute(minute: number) {
        setDraft(null);
        onChange(formatTimeValue({ hour: parts === null || endOfDay ? 0 : parts.hour, minute }));
    }

    return (
        <div className={cn("flex flex-col gap-3", className)}>
            <div className="flex flex-col gap-1.5">
                <label htmlFor={id} className="font-medium text-sm">
                    {labels.time}
                </label>
                <Input
                    id={id}
                    dir="ltr"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder={labels.placeholder}
                    className="text-center tabular-nums"
                    value={shown}
                    aria-invalid={draftInvalid || undefined}
                    aria-describedby={draftInvalid ? `${id}-error` : undefined}
                    onChange={(event) => {
                        setDraft(event.target.value);
                        commitDraft(event.target.value);
                    }}
                    onBlur={() => {
                        if (!draftInvalid) setDraft(null);
                    }}
                />
                {draftInvalid ? (
                    <span id={`${id}-error`} role="alert" className="text-destructive text-xs">
                        {labels.invalid}
                    </span>
                ) : null}
            </div>
            <div role="group" aria-label={labels.hour} className="grid grid-cols-6 gap-1" dir="ltr">
                {Array.from({ length: 24 }, (_, hour) => {
                    const active = parts !== null && !endOfDay && parts.hour === hour;
                    return (
                        <button
                            key={hour}
                            type="button"
                            aria-pressed={active}
                            onClick={() => pickHour(hour)}
                            className={cn(
                                CHIP,
                                active
                                    ? "bg-primary font-medium text-primary-foreground"
                                    : "hover:bg-accent hover:text-accent-foreground",
                            )}
                        >
                            {localizeDigits(String(hour).padStart(2, "0"), locale)}
                        </button>
                    );
                })}
            </div>
            <div role="group" aria-label={labels.minute} className="grid grid-cols-6 gap-1" dir="ltr">
                {minuteSteps(minuteStep).map((minute) => {
                    const active = parts !== null && !endOfDay && parts.minute === minute;
                    return (
                        <button
                            key={minute}
                            type="button"
                            aria-pressed={active}
                            onClick={() => pickMinute(minute)}
                            className={cn(
                                CHIP,
                                active
                                    ? "bg-primary font-medium text-primary-foreground"
                                    : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                            )}
                        >
                            {localizeDigits(`:${String(minute).padStart(2, "0")}`, locale)}
                        </button>
                    );
                })}
            </div>
            {allowEndOfDay ? (
                <button
                    type="button"
                    aria-pressed={endOfDay}
                    onClick={() => {
                        setDraft(null);
                        onChange("24:00");
                    }}
                    className={cn(
                        CHIP,
                        "px-3",
                        endOfDay ? "bg-primary font-medium text-primary-foreground" : "border border-input hover:bg-accent",
                    )}
                >
                    {labels.endOfDay}
                </button>
            ) : null}
        </div>
    );
}
TimeSelect.displayName = "TimeSelect";

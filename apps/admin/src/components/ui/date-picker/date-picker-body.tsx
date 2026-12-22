"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { cn } from "#/lib/utils";

import { DayGrid } from "./parts/day-grid";
import { TWO_MONTH_MIN_WIDTH_PX } from "./parts/day-grid-classes";
import { DialogActions } from "./parts/dialog-actions";
import { GranularityTabs } from "./parts/granularity-tabs";
import { HalfYearGrid } from "./parts/half-year-grid";
import { MonthGrid } from "./parts/month-grid";
import { OperatorChips } from "./parts/operator-chips";
import { QuarterGrid } from "./parts/quarter-grid";
import { ValueInput, type ValueSuggestion } from "./parts/value-input";
import { YearList } from "./parts/year-list";
import { smartStatus, suggestionDetail } from "./smart-status";
import { formatSmartValue } from "./smart/describe";
import type { UseDateFilterReturn } from "./use-date-filter";

interface DatePickerBodyProps {
    state: UseDateFilterReturn;
    fieldLabel?: string;
}

/**
 * The dialog body — the part that's identical between filter-mode (modal Dialog) and form-mode
 * (Popover). Reads everything from the headless hook and renders the active grid based on the
 * staged granularity.
 *
 * The operator chips and granularity tabs only show when there is a choice to make: a report
 * window or a range field is always «بین» two days, so a lone «بین» chip would only confuse.
 */
export function DatePickerBody({ state, fieldLabel }: DatePickerBodyProps) {
    const t = useTranslations("DatePicker");
    const [numberOfMonths, containerRef] = useResponsiveMonthCount();

    const suggestions: ValueSuggestion[] = state.suggestions.map((value) => ({
        label: formatSmartValue(value, state.calendar, state.locale),
        detail: suggestionDetail(value, state.calendar, state.locale),
    }));
    const status = smartStatus(state.parsed, state.calendar, state.locale, t);

    return (
        <div ref={containerRef} className="flex flex-col gap-3">
            <div className="flex min-h-7 items-center justify-between gap-2">
                <span className="font-semibold text-foreground text-ui">{fieldLabel ?? t("defaultFieldLabel")}</span>
                {state.allowedOperators.length > 1 && (
                    <OperatorChips
                        operator={state.operator}
                        allowed={state.allowedOperators}
                        onChange={state.setOperator}
                        labelFor={(op) => t(`operator.${op}`)}
                        groupLabel={t("operatorGroupLabel")}
                    />
                )}
            </div>

            <ValueInput
                value={state.inputValue}
                onChange={state.setInputValue}
                onSubmit={state.commit}
                onCancel={state.cancel}
                onSettle={state.settleInput}
                placeholder={t(`placeholder.${state.calendar}`)}
                aria-label={fieldLabel ?? t("defaultFieldLabel")}
                invalid={status?.tone === "danger"}
                status={status ?? { text: t(`hint.${state.calendar}`), tone: "faint" }}
                suggestions={suggestions}
                activeSuggestion={state.activeSuggestion}
                onMoveSuggestion={state.moveSuggestion}
                onPickSuggestion={(index, commit) => {
                    const value = state.suggestions[index];
                    if (value !== undefined) state.pickSuggestion(value, commit);
                }}
                suggestionsLabel={t("suggestions")}
            />

            {state.allowedGranularities.length > 1 && (
                <GranularityTabs
                    granularity={state.granularity}
                    allowed={state.allowedGranularities}
                    onChange={state.setGranularity}
                    labelFor={(g) => t(`granularity.${g}`)}
                    groupLabel={t("granularityGroupLabel")}
                />
            )}

            <ActiveGrid state={state} numberOfMonths={numberOfMonths} />

            <div className="sr-only" role="status" aria-live="polite">
                {state.ariaLiveAnnouncement}
            </div>

            <DialogActions
                onCancel={state.cancel}
                onApply={state.commit}
                disabledReason={state.applyBlocker === null ? undefined : t(`applyBlocked.${state.applyBlocker}`)}
                labels={{ cancel: t("cancel"), apply: t("apply"), applyKey: t("keys.apply"), cancelKey: t("keys.cancel") }}
            />
        </div>
    );
}

function ActiveGrid({ state, numberOfMonths }: { state: UseDateFilterReturn; numberOfMonths: number }) {
    if (state.granularity === "day") {
        return (
            <div className={cn("min-h-72")}>
                <DayGrid
                    calendar={state.calendar}
                    locale={state.locale}
                    operator={state.operator}
                    selection={state.selection}
                    onDayClick={state.handleDayClick}
                    numberOfMonths={numberOfMonths}
                    month={state.viewMonth}
                    onMonthChange={state.setViewMonth}
                />
            </div>
        );
    }
    if (state.granularity === "month") {
        return (
            <MonthGrid
                calendar={state.calendar}
                locale={state.locale}
                selected={monthSelection(state.selection)}
                onPick={state.handleMonthClick}
                ariaLabel="Month grid"
            />
        );
    }
    if (state.granularity === "quarter") {
        return (
            <QuarterGrid
                calendar={state.calendar}
                locale={state.locale}
                selected={quarterSelection(state.selection)}
                onPick={state.handleQuarterClick}
                ariaLabel="Quarter grid"
            />
        );
    }
    if (state.granularity === "half_year") {
        return (
            <HalfYearGrid
                calendar={state.calendar}
                locale={state.locale}
                selected={halfYearSelection(state.selection)}
                onPick={state.handleHalfYearClick}
                ariaLabel="Half-year grid"
            />
        );
    }
    return (
        <YearList
            calendar={state.calendar}
            locale={state.locale}
            selectedYear={yearSelection(state.selection)}
            onPick={state.handleYearClick}
            ariaLabel="Year list"
        />
    );
}

function monthSelection(sel: UseDateFilterReturn["selection"]): { year: number; monthZero: number } | null {
    if (sel.kind !== "period" || sel.granularity !== "month") return null;
    const m = /^(\d{3,4})-(\d{2})$/.exec(sel.value);
    if (m === null) return null;
    return { year: Number(m[1]), monthZero: Number(m[2]) - 1 };
}

function quarterSelection(sel: UseDateFilterReturn["selection"]): { year: number; quarter: 1 | 2 | 3 | 4 } | null {
    if (sel.kind !== "period" || sel.granularity !== "quarter") return null;
    const m = /^(\d{3,4})-Q([1-4])$/i.exec(sel.value);
    if (m === null) return null;
    return { year: Number(m[1]), quarter: Number(m[2]) as 1 | 2 | 3 | 4 };
}

function halfYearSelection(sel: UseDateFilterReturn["selection"]): { year: number; half: 1 | 2 } | null {
    if (sel.kind !== "period" || sel.granularity !== "half_year") return null;
    const m = /^(\d{3,4})-H([12])$/i.exec(sel.value);
    if (m === null) return null;
    return { year: Number(m[1]), half: Number(m[2]) as 1 | 2 };
}

function yearSelection(sel: UseDateFilterReturn["selection"]): number | null {
    if (sel.kind !== "period" || sel.granularity !== "year") return null;
    return Number(sel.value);
}

/**
 * Returns 1 or 2 based on the container's actual width via `ResizeObserver`. The threshold
 * comes from {@link TWO_MONTH_MIN_WIDTH_PX} which is computed from the day-grid's actual cell
 * size + gap + padding constants — so any future tweak to those numbers automatically
 * re-tunes the breakpoint instead of falling out of sync with a hard-coded magic value.
 *
 * Reads container width (not viewport) because the picker mounts inside dialogs / popovers /
 * sheets that may be much narrower than the window itself.
 *
 * Falls back to 2 during SSR so the desktop-first first paint matches the most common case.
 */
function useResponsiveMonthCount(): [number, React.RefCallback<HTMLDivElement>] {
    const [count, setCount] = useState(2);
    const [element, setElement] = useState<HTMLDivElement | null>(null);

    useEffect(() => {
        if (element === null || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver((entries) => {
            const entry = entries[0];
            if (entry === undefined) return;
            setCount(entry.contentRect.width >= TWO_MONTH_MIN_WIDTH_PX ? 2 : 1);
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, [element]);

    return [count, setElement];
}

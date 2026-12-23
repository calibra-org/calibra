"use client";

import { ChevronDown, Search } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";

import { formatNumber } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

import { foldText } from "../lib/category-tree";
import {
    amountInputText,
    amountLabel,
    caretAfterDigits,
    collapsedOptions,
    countDigits,
    type FacetAttribute,
    type FacetBrand,
    type FilterDraft,
    type FixedParams,
    isSwatchFacet,
    parsePrice,
    priceStep,
    TOGGLE_KEYS,
    TOGGLE_ON,
    type ToggleKey,
} from "../lib/filter-model";
import { RadioGroup, type RadioOption, RangeSlider, Switch } from "../ui/controls";
import { AdornedInput } from "../ui/field";
import { FOCUS_RING } from "../ui/styles";

import { PRICE_ENDS, PRICE_FIELD_LABEL, PRICE_FIELDS, PRICE_FILTER } from "./frame";

/** A major-unit amount in the locale's digits with the currency label (`۱۲٬۵۰۰٬۰۰۰ تومان`). */
export function useAmountLabel(currency: string): (value: number) => string {
    const locale = useLocale();
    return (value: number) => amountLabel(value, locale, currency);
}

/** The switch rows for the toggle filters (discounted / available / featured), minus the page's fixed ones. */
export function ToggleFilters({
    value,
    fixed,
    onToggle,
    className,
}: {
    value: FilterDraft;
    fixed: FixedParams;
    onToggle: (key: ToggleKey, on: boolean) => void;
    className?: string;
}) {
    const t = useTranslations("bazaar.catalog");
    const keys = TOGGLE_KEYS.filter((key) => !(key in fixed));
    if (keys.length === 0) return null;
    return (
        <div className={cn("divide-y divide-divider", className)}>
            {keys.map((key) => (
                <Switch
                    key={key}
                    checked={value[key] === TOGGLE_ON || Boolean(value[key])}
                    onCheckedChange={(on) => onToggle(key, on)}
                    label={t(`toggles.${key}`)}
                />
            ))}
        </div>
    );
}

/** Format a typed amount for display in the field (locale digits, grouped); blank stays blank. */
function displayAmount(value: number | null, locale: string): string {
    return value === null ? "" : formatNumber(Math.round(value), locale);
}

/**
 * The price filter: two amount rows ("from … Toman", "to … Toman"; typed digits in either script are
 * regrouped live in the locale's digits) above a two-thumb slider over the listing's span. It reports a change once the shopper settles (thumb released, field blurred or
 * Enter), as major-unit strings; an end left at the span's edge is reported as `undefined` (no
 * bound), so dragging back to the edges removes the filter.
 */
export function PriceFilter({
    min,
    max,
    span,
    currency,
    onChange,
}: {
    min: string | undefined;
    max: string | undefined;
    span: { min: number; max: number } | null;
    currency: string;
    onChange: (min: string | undefined, max: string | undefined) => void;
}) {
    const t = useTranslations("bazaar.catalog");
    const locale = useLocale();
    const id = useId();
    const amount = useAmountLabel(currency);
    const step = span ? priceStep(span.max - span.min) : 1;
    const clamp = (value: number) => (span ? Math.min(span.max, Math.max(span.min, value)) : value);
    const fromUrl = (): [number, number] | null => {
        if (!span) return null;
        const lo = parsePrice(min);
        const hi = parsePrice(max);
        return [clamp(lo ?? span.min), clamp(hi ?? span.max)];
    };
    const [range, setRange] = useState<[number, number] | null>(fromUrl);
    const [lowText, setLowText] = useState(() => displayAmount(parsePrice(min), locale));
    const [highText, setHighText] = useState(() => displayAmount(parsePrice(max), locale));

    /** Re-sync from the applied URL bounds (or a new span) — derived during render, not in an effect. */
    const syncKey = `${min ?? ""}|${max ?? ""}|${span?.min ?? ""}|${span?.max ?? ""}|${locale}`;
    const [synced, setSynced] = useState(syncKey);
    if (synced !== syncKey) {
        setSynced(syncKey);
        setRange(fromUrl());
        setLowText(displayAmount(parsePrice(min), locale));
        setHighText(displayAmount(parsePrice(max), locale));
    }

    /** Report a settled pair; edges of the span mean "no bound". */
    const commit = (lo: number | null, hi: number | null) => {
        let low = lo;
        let high = hi;
        if (low !== null && high !== null && low > high) [low, high] = [high, low];
        const atMin = low === null || (span !== null && low <= span.min);
        const atMax = high === null || (span !== null && high >= span.max);
        onChange(atMin ? undefined : String(Math.round(low!)), atMax ? undefined : String(Math.round(high!)));
    };

    const commitFields = () => commit(parsePrice(lowText), parsePrice(highText));

    /** Reformat as the shopper types (grouped, locale digits) and keep the caret beside the same digit. */
    const typeAmount = (input: HTMLInputElement, setText: (text: string) => void) => {
        const caret = input.selectionStart ?? input.value.length;
        const digitsBefore = countDigits(input.value.slice(0, caret));
        const next = amountInputText(input.value, locale);
        setText(next);
        requestAnimationFrame(() => {
            if (document.activeElement !== input) return;
            const position = caretAfterDigits(next, digitsBefore);
            input.setSelectionRange(position, position);
        });
    };

    return (
        <div className={PRICE_FILTER}>
            <form
                className={PRICE_FIELDS}
                onSubmit={(event) => {
                    event.preventDefault();
                    commitFields();
                }}
            >
                {(
                    [
                        ["low", t("priceFrom"), t("priceMin"), lowText, setLowText, span ? displayAmount(span.min, locale) : ""],
                        ["high", t("priceTo"), t("priceMax"), highText, setHighText, span ? displayAmount(span.max, locale) : ""],
                    ] as const
                ).map(([key, label, aria, text, setText, placeholder]) => (
                    <AdornedInput
                        key={key}
                        id={`${id}-${key}`}
                        start={<span className={PRICE_FIELD_LABEL}>{label}</span>}
                        end={currency}
                        inputMode="numeric"
                        autoComplete="off"
                        enterKeyHint="done"
                        aria-label={aria}
                        value={text}
                        placeholder={placeholder}
                        onChange={(event) => typeAmount(event.currentTarget, setText)}
                        onBlur={commitFields}
                        inputClassName="font-medium tabular-nums placeholder:font-normal"
                    />
                ))}
                <button type="submit" className="sr-only">
                    {t("priceApply")}
                </button>
            </form>
            {span && range ? (
                <div className="flex flex-col">
                    <RangeSlider
                        value={range}
                        min={span.min}
                        max={span.max}
                        step={step}
                        thumbLabels={[t("priceMin"), t("priceMax")]}
                        onValueChange={(next) => {
                            setRange(next);
                            setLowText(next[0] <= span.min ? "" : displayAmount(next[0], locale));
                            setHighText(next[1] >= span.max ? "" : displayAmount(next[1], locale));
                        }}
                        onValueCommitted={(next) => commit(next[0], next[1])}
                    />
                    <div className={PRICE_ENDS}>
                        <span>{amount(span.min)}</span>
                        <span>{amount(span.max)}</span>
                    </div>
                </div>
            ) : null}
        </div>
    );
}

/** How many options a compact (sidebar) facet list shows before "show more". */
const COMPACT_LIMIT = 6;

/**
 * A facet's single-choice option list. `compact` (the desktop sidebar) lays options out as dense
 * hover rows and collapses past {@link COMPACT_LIMIT} behind a "show N more" toggle (the chosen
 * option always stays visible); otherwise (the phone sheet's own screen) every option is a full
 * 52px row.
 */
function FacetOptions({
    label,
    value,
    options,
    onValueChange,
    compact,
}: {
    label: string;
    value: string;
    options: RadioOption[];
    onValueChange: (value: string) => void;
    compact: boolean;
}) {
    const t = useTranslations("bazaar.catalog");
    const locale = useLocale();
    const [expanded, setExpanded] = useState(false);
    const listId = useId();
    const { shown, hidden } = compact
        ? collapsedOptions(options, COMPACT_LIMIT, expanded, (option) => option.value === value)
        : { shown: options, hidden: 0 };
    const toggleable = compact && (expanded || hidden > 0);
    return (
        <div className="flex flex-col">
            <div id={listId}>
                <RadioGroup
                    label={label}
                    value={value}
                    onValueChange={onValueChange}
                    options={shown}
                    variant={compact ? "list" : "rows"}
                    className={cn(toggleable && "pb-1")}
                />
            </div>
            {toggleable ? (
                <button
                    type="button"
                    aria-expanded={expanded}
                    aria-controls={listId}
                    onClick={() => setExpanded((open) => !open)}
                    className={cn(
                        "-mx-1 inline-flex min-h-9 items-center gap-1 self-start rounded-control px-1 text-body-sm font-bold text-accent-ink hover:underline",
                        FOCUS_RING,
                    )}
                >
                    {expanded ? t("optionsLess") : t("optionsMore", { formatted: formatNumber(hidden, locale) })}
                    <ChevronDown
                        aria-hidden="true"
                        className={cn("size-4 transition-[rotate] duration-200", expanded && "rotate-180")}
                    />
                </button>
            ) : null}
        </div>
    );
}

/** The brand filter: a searchable single-choice list ("any" first). */
export function BrandFilter({
    value,
    brands,
    onChange,
    compact = false,
}: {
    value: string | undefined;
    brands: FacetBrand[];
    onChange: (value: string | undefined) => void;
    /** Dense rows that collapse behind "show more" (the desktop sidebar). */
    compact?: boolean;
}) {
    const t = useTranslations("bazaar.catalog");
    const [query, setQuery] = useState("");
    const visible = useMemo(() => {
        const needle = foldText(query);
        const matches = needle === "" ? brands : brands.filter((b) => foldText(b.label).includes(needle));
        /** Keep the selected brand visible even when the search hides it. */
        const selected = brands.find((b) => b.value === value);
        return selected && !matches.includes(selected) ? [selected, ...matches] : matches;
    }, [brands, query, value]);
    return (
        <div className="flex flex-col gap-2">
            {brands.length > 8 ? (
                <AdornedInput
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={t("brandSearch")}
                    aria-label={t("brandSearch")}
                    start={<Search aria-hidden="true" className="size-4" />}
                    className="h-10"
                />
            ) : null}
            {visible.length === 0 ? (
                <p className="py-4 text-center text-body-sm text-muted-foreground">{t("brandNone")}</p>
            ) : (
                <FacetOptions
                    label={t("brand")}
                    value={value ?? ""}
                    onValueChange={(next) => onChange(next === "" ? undefined : next)}
                    options={[
                        ...(query === "" ? [{ value: "", label: t("any") }] : []),
                        ...visible.map((b) => ({ value: b.value, label: <bdi>{b.label}</bdi> })),
                    ]}
                    compact={compact && query === ""}
                />
            )}
        </div>
    );
}

/** One attribute's single-choice term list; colour attributes show a swatch beside each name. */
export function AttributeFilter({
    attribute,
    value,
    onChange,
    compact = false,
}: {
    attribute: FacetAttribute;
    /** The URL's `attr` (`code:slug`), whichever attribute it names. */
    value: string | undefined;
    onChange: (value: string | undefined) => void;
    /** Dense rows that collapse behind "show more" (the desktop sidebar). */
    compact?: boolean;
}) {
    const t = useTranslations("bazaar.catalog");
    const swatch = isSwatchFacet(attribute);
    const [code, slug] = value?.split(":", 2) ?? [];
    const selected = code === attribute.code ? (slug ?? "") : "";
    return (
        <FacetOptions
            label={attribute.name}
            value={selected}
            onValueChange={(next) => onChange(next === "" ? undefined : `${attribute.code}:${next}`)}
            options={[
                { value: "", label: t("any") },
                ...attribute.terms.map((term) => ({
                    value: term.slug,
                    label:
                        swatch && term.color ? (
                            <span className="flex items-center gap-2">
                                <span
                                    aria-hidden="true"
                                    className="size-4 shrink-0 rounded-full border border-border-strong"
                                    style={{ backgroundColor: term.color }}
                                />
                                <bdi className="min-w-0">{term.label}</bdi>
                            </span>
                        ) : (
                            <bdi>{term.label}</bdi>
                        ),
                })),
            ]}
            compact={compact}
        />
    );
}

/** The current value of an attribute facet, as its term label (for row/accordion meta), else `null`. */
export function attributeValueLabel(attribute: FacetAttribute, value: string | undefined): string | null {
    const [code, slug] = value?.split(":", 2) ?? [];
    if (code !== attribute.code) return null;
    return attribute.terms.find((term) => term.slug === slug)?.label ?? null;
}

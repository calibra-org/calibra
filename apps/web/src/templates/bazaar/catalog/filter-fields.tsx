"use client";

import { Search } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";

import { formatNumber } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

import { foldText } from "../lib/category-tree";
import {
    amountLabel,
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
import { RadioGroup, RangeSlider, Switch } from "../ui/controls";
import { Input } from "../ui/field";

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
 * The price filter: a two-thumb slider over the listing's span plus two amount fields (Persian or
 * Latin digits). It reports a change once the shopper settles (thumb released, field blurred or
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

    return (
        <div className="flex flex-col gap-4">
            {span && range ? (
                <div className="flex flex-col gap-1 px-1">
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
                    <div className="flex justify-between text-caption text-muted-foreground tabular-nums">
                        <span>{amount(span.min)}</span>
                        <span>{amount(span.max)}</span>
                    </div>
                </div>
            ) : null}
            <form
                className="grid grid-cols-2 gap-3"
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
                    <label key={key} htmlFor={`${id}-${key}`} className="flex flex-col gap-1">
                        <span className="text-body-sm text-muted-foreground">{label}</span>
                        <span className="relative flex items-center">
                            <Input
                                id={`${id}-${key}`}
                                inputMode="numeric"
                                autoComplete="off"
                                aria-label={aria}
                                value={text}
                                placeholder={placeholder}
                                onChange={(event) => setText(event.target.value)}
                                onBlur={commitFields}
                                className="pe-14 tabular-nums"
                            />
                            <span className="pointer-events-none absolute end-3 text-caption text-muted-foreground">
                                {currency}
                            </span>
                        </span>
                    </label>
                ))}
                <button type="submit" className="sr-only">
                    {t("priceApply")}
                </button>
            </form>
        </div>
    );
}

/** The brand filter: a searchable single-choice list ("any" first). */
export function BrandFilter({
    value,
    brands,
    onChange,
    listClassName,
}: {
    value: string | undefined;
    brands: FacetBrand[];
    onChange: (value: string | undefined) => void;
    listClassName?: string;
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
                <div className="relative flex items-center">
                    <Search aria-hidden="true" className="pointer-events-none absolute start-3 size-4 text-muted-foreground" />
                    <Input
                        type="search"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder={t("brandSearch")}
                        aria-label={t("brandSearch")}
                        className="h-10 ps-9"
                    />
                </div>
            ) : null}
            {visible.length === 0 ? (
                <p className="py-4 text-center text-body-sm text-muted-foreground">{t("brandNone")}</p>
            ) : (
                <RadioGroup
                    label={t("brand")}
                    value={value ?? ""}
                    onValueChange={(next) => onChange(next === "" ? undefined : next)}
                    options={[
                        ...(query === "" ? [{ value: "", label: t("any") }] : []),
                        ...visible.map((b) => ({ value: b.value, label: <bdi>{b.label}</bdi> })),
                    ]}
                    className={listClassName}
                />
            )}
        </div>
    );
}

/** One attribute's single-choice term list; colour attributes show a swatch on each row. */
export function AttributeFilter({
    attribute,
    value,
    onChange,
    listClassName,
}: {
    attribute: FacetAttribute;
    /** The URL's `attr` (`code:slug`), whichever attribute it names. */
    value: string | undefined;
    onChange: (value: string | undefined) => void;
    listClassName?: string;
}) {
    const t = useTranslations("bazaar.catalog");
    const swatch = isSwatchFacet(attribute);
    const [code, slug] = value?.split(":", 2) ?? [];
    const selected = code === attribute.code ? (slug ?? "") : "";
    return (
        <RadioGroup
            label={attribute.name}
            value={selected}
            onValueChange={(next) => onChange(next === "" ? undefined : `${attribute.code}:${next}`)}
            options={[
                { value: "", label: t("any") },
                ...attribute.terms.map((term) => ({
                    value: term.slug,
                    label: <bdi>{term.label}</bdi>,
                    end:
                        swatch && term.color ? (
                            <span
                                aria-hidden="true"
                                className="size-5 shrink-0 rounded-full border border-border-strong"
                                style={{ backgroundColor: term.color }}
                            />
                        ) : undefined,
                })),
            ]}
            className={listClassName}
        />
    );
}

/** The current value of an attribute facet, as its term label (for row/accordion meta), else `null`. */
export function attributeValueLabel(attribute: FacetAttribute, value: string | undefined): string | null {
    const [code, slug] = value?.split(":", 2) ?? [];
    if (code !== attribute.code) return null;
    return attribute.terms.find((term) => term.slug === slug)?.label ?? null;
}

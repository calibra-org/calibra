"use client";

import { cn } from "@raayti/shared";
import { Check, ChevronDown, Search } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useId, useState } from "react";

import {
    type FilterDraft,
    formatPriceInput,
    parsePriceInput,
    priceDigits,
    priceStep,
    searchOptions,
    spanPercent,
    swatchInk,
} from "#/lib/catalog-filters";
import { formatNumber, localDigits } from "#/lib/format";

export interface FacetBrand {
    value: string;
    label: string;
}

export interface FacetAttribute {
    code: string;
    name: string;
    /** `color` is the term's `color_hex` (a swatch), or `null` (a text chip). */
    terms: { slug: string; label: string; color: string | null }[];
}

/** Brands shown before "show all" / the search box appear. */
const BRANDS_FOLDED = 6;
/** From this many brands on, the brand list gets a search box. */
const BRAND_SEARCH_FROM = 9;

/**
 * A filter section: a compact header button (title, how many of its filters are on, chevron) that
 * folds the section, an inline "clear" for that section, and a `<fieldset>` whose `<legend>` names
 * the group for assistive tech. The legend is visually hidden because the header already shows the
 * title, so the browser's legend-in-the-border layout never adds a gap.
 */
function Section({
    title,
    count = 0,
    onClear,
    children,
}: {
    title: string;
    count?: number;
    onClear?: () => void;
    children: ReactNode;
}) {
    const t = useTranslations("catalog");
    const locale = useLocale();
    const [open, setOpen] = useState(true);
    const bodyId = useId();
    return (
        <div className="px-4 py-3.5">
            <div className="relative">
                <h3>
                    <button
                        type="button"
                        aria-expanded={open}
                        aria-controls={bodyId}
                        onClick={() => setOpen((value) => !value)}
                        className={cn(
                            "group flex w-full items-center gap-2 rounded-md py-1 text-start text-sm font-bold text-foreground outline-none focus-visible:ring-4 focus-visible:ring-ring",
                            count > 0 && onClear && "pe-16",
                        )}
                    >
                        <span className="truncate">{title}</span>
                        {count > 0 ? (
                            <span className="grid h-5 min-w-5 place-items-center rounded-full bg-accent-soft px-1.5 text-2xs font-bold text-accent-ink">
                                <span className="sr-only">{t("activeInSection", { count })}</span>
                                <span aria-hidden="true">{localDigits(count, locale)}</span>
                            </span>
                        ) : null}
                        <ChevronDown
                            aria-hidden="true"
                            className={cn(
                                "ms-auto size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:text-foreground",
                                !open && "-rotate-90 rtl:rotate-90",
                            )}
                        />
                    </button>
                </h3>
                {count > 0 && onClear ? (
                    <button
                        type="button"
                        onClick={onClear}
                        aria-label={t("clearSection", { section: title })}
                        className="absolute end-6 top-1/2 -translate-y-1/2 rounded-md px-1.5 py-1 text-xs font-semibold text-muted-foreground transition outline-none hover:text-foreground focus-visible:ring-4 focus-visible:ring-ring"
                    >
                        {t("clear")}
                    </button>
                ) : null}
            </div>
            <fieldset id={bodyId} hidden={!open} className="m-0 mt-2.5 min-w-0 border-0 p-0">
                <legend className="sr-only">{title}</legend>
                {children}
            </fieldset>
        </div>
    );
}

/** An on/off filter as a switch row: label first, the switch at the row's end. Native checkbox underneath. */
function SwitchRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (next: boolean) => void }) {
    return (
        <label className="flex min-h-10 cursor-pointer items-center justify-between gap-3 rounded-lg py-1 text-sm text-foreground">
            <span className={cn("min-w-0", checked && "font-semibold")}>{label}</span>
            <span className="relative inline-flex h-6 w-10 shrink-0">
                <input
                    type="checkbox"
                    role="switch"
                    aria-checked={checked}
                    checked={checked}
                    onChange={(event) => onChange(event.target.checked)}
                    className="peer absolute inset-0 m-0 cursor-pointer appearance-none rounded-full bg-border-strong transition-colors checked:bg-accent focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none"
                />
                <span
                    aria-hidden="true"
                    className="pointer-events-none absolute start-0.5 top-0.5 size-5 rounded-full bg-surface shadow-xs transition-transform duration-200 peer-checked:translate-x-4 rtl:peer-checked:-translate-x-4"
                />
            </span>
        </label>
    );
}

/** The price section's body: two grouped-number fields over the listing's span, and a dual-thumb slider. */
function PriceFields({
    draft,
    span,
    live,
    onCommit,
}: {
    draft: FilterDraft;
    span: { min: number; max: number } | null;
    /** Desktop: commit on Enter / blur / slider release. Sheet: every edit goes straight into the draft. */
    live: boolean;
    onCommit: (min: string | undefined, max: string | undefined) => void;
}) {
    const t = useTranslations("catalog");
    const locale = useLocale();
    const [min, setMin] = useState(() => formatPriceInput(draft.min, locale));
    const [max, setMax] = useState(() => formatPriceInput(draft.max, locale));
    const minId = useId();
    const maxId = useId();

    const committed = (value: string) => priceDigits(value) || undefined;
    /** Follow the draft when it changes from outside (a chip removed, "clear", back button), keep what is being typed otherwise. */
    const [seen, setSeen] = useState<[string | undefined, string | undefined]>([draft.min, draft.max]);
    if (seen[0] !== draft.min || seen[1] !== draft.max) {
        setSeen([draft.min, draft.max]);
        if (committed(min) !== (priceDigits(draft.min) || undefined)) setMin(formatPriceInput(draft.min, locale));
        if (committed(max) !== (priceDigits(draft.max) || undefined)) setMax(formatPriceInput(draft.max, locale));
    }
    const dirty =
        committed(min) !== (priceDigits(draft.min) || undefined) || committed(max) !== (priceDigits(draft.max) || undefined);
    const commit = (nextMin = min, nextMax = max) => {
        if (
            live &&
            committed(nextMin) === (priceDigits(draft.min) || undefined) &&
            committed(nextMax) === (priceDigits(draft.max) || undefined)
        ) {
            return;
        }
        onCommit(committed(nextMin), committed(nextMax));
    };
    const edit = (which: "min" | "max", raw: string) => {
        const text = formatPriceInput(raw, locale);
        if (which === "min") setMin(text);
        else setMax(text);
        if (!live) onCommit(committed(which === "min" ? text : min), committed(which === "max" ? text : max));
    };

    const step = span ? priceStep(span.max - span.min) : 1;
    const lo = span ? Math.min(Math.max(parsePriceInput(min) ?? span.min, span.min), span.max) : 0;
    const hi = span ? Math.max(Math.min(parsePriceInput(max) ?? span.max, span.max), lo) : 0;
    const slide = (which: "min" | "max", value: number) => {
        if (!span) return;
        if (which === "min") {
            const next = Math.min(value, hi - step);
            const text = next <= span.min ? "" : formatPriceInput(String(next), locale);
            setMin(text);
            if (!live) onCommit(committed(text), committed(max));
        } else {
            const next = Math.max(value, lo + step);
            const text = next >= span.max ? "" : formatPriceInput(String(next), locale);
            setMax(text);
            if (!live) onCommit(committed(min), committed(text));
        }
    };
    const release = () => {
        if (live) commit();
    };

    const field = (which: "min" | "max") => {
        const id = which === "min" ? minId : maxId;
        const value = which === "min" ? min : max;
        const hint = span ? formatNumber(which === "min" ? span.min : span.max, locale) : undefined;
        return (
            <div className="min-w-0 space-y-1">
                <label htmlFor={id} className="block text-xs text-muted-foreground">
                    {which === "min" ? t("priceMin") : t("priceMax")}
                </label>
                <input
                    id={id}
                    inputMode="numeric"
                    autoComplete="off"
                    enterKeyHint="done"
                    value={value}
                    placeholder={hint}
                    aria-label={which === "min" ? t("priceMinLabel") : t("priceMaxLabel")}
                    onChange={(event) => edit(which, event.target.value)}
                    onBlur={() => live && commit()}
                    className="h-10 w-full min-w-0 rounded-lg border border-border-strong bg-field px-2.5 text-base text-foreground tabular-nums transition-[border-color,box-shadow] outline-none placeholder:text-muted-foreground/70 hover:border-foreground/30 focus:border-accent-ink focus:ring-4 focus:ring-ring sm:text-sm"
                />
            </div>
        );
    };

    return (
        <form
            className="space-y-3"
            onSubmit={(event) => {
                event.preventDefault();
                commit();
            }}
        >
            <div className="grid grid-cols-2 gap-2">
                {field("min")}
                {field("max")}
            </div>
            {span ? (
                <div className="relative h-6">
                    <div aria-hidden="true" className="absolute inset-x-2 top-1/2 h-1 -translate-y-1/2 rounded-full bg-border">
                        <div
                            className="absolute inset-y-0 rounded-full bg-accent"
                            style={{
                                insetInlineStart: `${spanPercent(lo, span.min, span.max)}%`,
                                insetInlineEnd: `${100 - spanPercent(hi, span.min, span.max)}%`,
                            }}
                        />
                    </div>
                    {(["min", "max"] as const).map((which) => (
                        <input
                            key={which}
                            type="range"
                            min={span.min}
                            max={span.max}
                            step={step}
                            value={which === "min" ? lo : hi}
                            aria-label={which === "min" ? t("priceMinLabel") : t("priceMaxLabel")}
                            aria-valuetext={formatNumber(which === "min" ? lo : hi, locale)}
                            onChange={(event) => slide(which, Number(event.target.value))}
                            onPointerUp={release}
                            onKeyUp={release}
                            className={cn(
                                "pointer-events-none absolute inset-0 m-0 h-6 w-full cursor-pointer appearance-none bg-transparent outline-none",
                                "[&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:size-5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-accent [&::-webkit-slider-thumb]:bg-surface [&::-webkit-slider-thumb]:shadow-xs [&::-webkit-slider-thumb]:transition-shadow",
                                "[&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:size-5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-accent [&::-moz-range-thumb]:bg-surface",
                                "focus-visible:[&::-webkit-slider-thumb]:ring-4 focus-visible:[&::-webkit-slider-thumb]:ring-ring focus-visible:[&::-moz-range-thumb]:ring-4 focus-visible:[&::-moz-range-thumb]:ring-ring",
                                which === "max" && "z-10",
                            )}
                        />
                    ))}
                </div>
            ) : null}
            {live && dirty ? (
                <button
                    type="submit"
                    className="h-9 w-full rounded-lg bg-accent-soft text-sm font-semibold text-accent-ink transition outline-none hover:bg-accent/15 focus-visible:ring-4 focus-visible:ring-ring"
                >
                    {t("applyPrice")}
                </button>
            ) : null}
        </form>
    );
}

/**
 * The brand section's body: a single-choice list (the API filters one brand at a time), with a
 * search box once the shop has many brands and "show all" for the folded tail. A row is a native
 * radio (arrow keys move the choice); clicking the chosen brand again clears it.
 */
function BrandList({
    brands,
    value,
    onChange,
}: {
    brands: FacetBrand[];
    value: string | undefined;
    onChange: (next: string | undefined) => void;
}) {
    const t = useTranslations("catalog");
    const locale = useLocale();
    const name = useId();
    const [query, setQuery] = useState("");
    const [expanded, setExpanded] = useState(false);
    const searchable = brands.length >= BRAND_SEARCH_FROM;
    const matches = searchOptions(brands, query);
    const folded = !expanded && query.trim() === "" && brands.length > BRANDS_FOLDED + 1;
    const selected = brands.find((brand) => brand.value === value);
    const visible = folded
        ? [...brands.slice(0, BRANDS_FOLDED), ...(selected && brands.indexOf(selected) >= BRANDS_FOLDED ? [selected] : [])]
        : matches;

    return (
        <div className="space-y-2">
            {searchable ? (
                <label className="flex h-9 items-center gap-2 rounded-lg bg-muted px-2.5 transition focus-within:ring-4 focus-within:ring-ring">
                    <Search aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                    <input
                        type="search"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder={t("brandSearch")}
                        aria-label={t("brandSearch")}
                        className="h-full w-full min-w-0 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground sm:text-sm"
                    />
                </label>
            ) : null}
            {visible.length > 0 ? (
                <ul className="-mx-2 space-y-px">
                    {visible.map((brand) => {
                        const active = brand.value === value;
                        return (
                            <li key={brand.value}>
                                <label
                                    className={cn(
                                        "relative flex min-h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2 text-sm transition has-[input:focus-visible]:ring-4 has-[input:focus-visible]:ring-ring",
                                        active
                                            ? "bg-accent-soft font-semibold text-accent-ink"
                                            : "text-foreground hover:bg-muted",
                                    )}
                                >
                                    <input
                                        type="radio"
                                        name={name}
                                        value={brand.value}
                                        checked={active}
                                        onChange={() => onChange(brand.value)}
                                        onClick={() => {
                                            if (active) onChange(undefined);
                                        }}
                                        className="sr-only"
                                    />
                                    <span className="min-w-0 flex-1 truncate">{brand.label}</span>
                                    {active ? <Check aria-hidden="true" strokeWidth={2.5} className="size-4 shrink-0" /> : null}
                                </label>
                            </li>
                        );
                    })}
                </ul>
            ) : (
                <p className="py-2 text-sm text-muted-foreground">{t("noBrandMatch")}</p>
            )}
            {query.trim() === "" && brands.length > BRANDS_FOLDED + 1 ? (
                <button
                    type="button"
                    onClick={() => setExpanded((v) => !v)}
                    aria-expanded={expanded}
                    className="rounded-md text-sm font-semibold text-accent-ink outline-none hover:underline focus-visible:ring-4 focus-visible:ring-ring"
                >
                    {expanded ? t("showLess") : t("showAll", { count: formatNumber(brands.length, locale) })}
                </button>
            ) : null}
        </div>
    );
}

/**
 * An attribute's terms as chips; a term with a colour (`color_hex`) leads with its swatch, a check
 * drawn in whichever ink reads on that colour when chosen. Single choice (one attribute term at a
 * time across the listing, as the API filters); native radios, a chosen chip clicks off again.
 */
function TermChips({
    attribute,
    value,
    onChange,
}: {
    attribute: FacetAttribute;
    value: string | undefined;
    onChange: (next: string | undefined) => void;
}) {
    const name = useId();
    return (
        <ul className="flex flex-wrap gap-1.5">
            {attribute.terms.map((term) => {
                const termValue = `${attribute.code}:${term.slug}`;
                const active = value === termValue;
                const ink = term.color ? swatchInk(term.color) : null;
                return (
                    <li key={term.slug}>
                        <label
                            data-swatch={term.color ? "" : undefined}
                            className={cn(
                                "relative inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border text-sm transition select-none has-[input:focus-visible]:ring-4 has-[input:focus-visible]:ring-ring",
                                term.color ? "ps-1 pe-3" : "px-3",
                                active
                                    ? "border-accent-ink bg-accent-soft font-semibold text-accent-ink"
                                    : "border-border-strong bg-surface text-foreground hover:border-foreground/40",
                            )}
                        >
                            <input
                                type="radio"
                                name={name}
                                value={termValue}
                                checked={active}
                                onChange={() => onChange(termValue)}
                                onClick={() => {
                                    if (active) onChange(undefined);
                                }}
                                className="sr-only"
                            />
                            {term.color && ink ? (
                                <span
                                    aria-hidden="true"
                                    style={{ backgroundColor: term.color }}
                                    className={cn(
                                        "grid size-6 shrink-0 place-items-center rounded-full",
                                        ink.light
                                            ? "ring-1 ring-border-strong ring-inset"
                                            : "ring-1 ring-foreground/10 ring-inset",
                                    )}
                                >
                                    {active ? (
                                        <Check
                                            strokeWidth={3}
                                            className={cn("size-3.5", ink.ink === "light" ? "text-surface" : "text-foreground")}
                                        />
                                    ) : null}
                                </span>
                            ) : null}
                            {term.label}
                        </label>
                    </li>
                );
            })}
        </ul>
    );
}

/**
 * The starter template's filter sections, controlled by a {@link FilterDraft}: availability
 * switches, price range, brand, then each attribute. `live` (the desktop sidebar) means every
 * change navigates, so the price commits only on Enter / blur / slider release; the phone sheet
 * edits its draft on every keystroke and applies it from its footer.
 */
export function FilterFields({
    draft,
    onChange,
    brands,
    attributes,
    price,
    symbol,
    live,
}: {
    draft: FilterDraft;
    onChange: (next: FilterDraft) => void;
    brands: FacetBrand[];
    attributes: FacetAttribute[];
    price: { min: number; max: number } | null;
    symbol: string;
    live: boolean;
}) {
    const t = useTranslations("catalog");
    const set = (patch: FilterDraft) => {
        const next: FilterDraft = { ...draft, ...patch };
        for (const key of Object.keys(next) as (keyof FilterDraft)[]) if (!next[key]) delete next[key];
        onChange(next);
    };
    const toggles = [
        ["in_stock", t("inStockOnly")],
        ["on_sale", t("onSaleOnly")],
        ["featured", t("featuredOnly")],
    ] as const;
    const toggleCount = toggles.filter(([key]) => draft[key]).length;
    const priceCount = draft.min || draft.max ? 1 : 0;

    return (
        <div className="divide-y divide-border">
            <Section
                title={t("availability")}
                count={toggleCount}
                onClear={() => set({ in_stock: undefined, on_sale: undefined, featured: undefined })}
            >
                <div className="space-y-0.5">
                    {toggles.map(([key, label]) => (
                        <SwitchRow
                            key={key}
                            label={label}
                            checked={Boolean(draft[key])}
                            onChange={(on) => set({ [key]: on ? "1" : undefined })}
                        />
                    ))}
                </div>
            </Section>

            <Section title={t("price", { symbol })} count={priceCount} onClear={() => set({ min: undefined, max: undefined })}>
                <PriceFields draft={draft} span={price} live={live} onCommit={(min, max) => set({ min, max })} />
            </Section>

            {brands.length > 0 ? (
                <Section title={t("brand")} count={draft.brand ? 1 : 0} onClear={() => set({ brand: undefined })}>
                    <BrandList brands={brands} value={draft.brand} onChange={(brand) => set({ brand })} />
                </Section>
            ) : null}

            {attributes.map((attribute) => {
                const active = draft.attr?.startsWith(`${attribute.code}:`) ? 1 : 0;
                return (
                    <Section key={attribute.code} title={attribute.name} count={active} onClear={() => set({ attr: undefined })}>
                        <TermChips attribute={attribute} value={draft.attr} onChange={(attr) => set({ attr })} />
                    </Section>
                );
            })}
        </div>
    );
}

"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";
import {
    type KeyboardEvent as ReactKeyboardEvent,
    type ReactNode,
    type RefObject,
    useCallback,
    useLayoutEffect,
    useRef,
    useState,
} from "react";
import { flushSync } from "react-dom";

import { HoverCard, HoverCardContent, HoverCardTrigger } from "#/components/ui/hover-card";
import { ArrowUpRight } from "#/icons";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { cn } from "#/lib/utils";

import { type ChipFit, fitChips, sameChipFit } from "./chip-fit";
import { MutedEmpty } from "./shared";

/** One value of a list cell. `onSelect` / `href` make the chip in the hover card act; `onOpen` / `openHref` add an «open» button beside it. */
export interface DataGridCellListItem {
    key: string;
    label: string;
    /** The chip's own action in the hover card (e.g. filter the grid by this value). */
    onSelect?: () => void;
    /** The chip as a link instead of a button. Ignored when `onSelect` is set. */
    href?: string;
    /** The small «open» button after the chip (e.g. the term's detail sheet). */
    onOpen?: () => void;
    /** The «open» button as a link. Ignored when `onOpen` is set. */
    openHref?: string;
}

export interface DataGridCellListProps {
    items: readonly DataGridCellListItem[];
    locale: Locale;
    /** The hover card's heading («همه دسته‌بندی‌ها»). */
    title?: string;
    /** `code`: LTR mono chips (coupon codes, postcodes). Default: the §6.7 tag chip. */
    variant?: "tag" | "code";
    /** Accessible name of a chip's own action (`label` → «فیلتر با …»). */
    selectLabel?: (label: string) => string;
    /** One muted line under the card's heading that says what a click on a chip does. */
    hint?: string;
    /** What an empty list renders. Default: the muted em-dash. */
    empty?: ReactNode;
}

/** The chip gap (`gap-1`), mirrored in the measuring row. */
const CHIP_GAP = 4;
/** Base UI's hover delays: long enough that a pointer crossing the grid or clicking the row never opens it. */
const OPEN_DELAY = 450;
const CLOSE_DELAY = 150;

const TAG_CHIP = "inline-block h-5 rounded-md bg-muted px-2 text-meta text-muted-foreground leading-5 whitespace-nowrap";
const CODE_CHIP =
    "inline-block h-5 rounded-sm bg-muted px-1.5 font-mono text-meta text-muted-foreground leading-5 whitespace-nowrap";
const COUNTER_CHIP =
    "inline-flex h-5 shrink-0 items-center rounded-md bg-muted px-1.5 text-micro text-muted-foreground tabular-nums";
const ACTION_CLASS =
    "transition-colors hover:bg-secondary-hover hover:text-foreground outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring";

/**
 * Kind 10, the list cell: categories, tags, brands, codes, places. One line of whole chips: as many
 * as the column fits (measured, so a chip is never clipped mid-word), then a «+N» counter. Only when
 * not even one chip fits does the first ellipsize. Hovering (after a short delay), focusing or, on
 * touch, tapping the cell opens a hover card with every value, wrapped and actionable. A mouse click
 * on the cell still opens the row; the card never opens under a press.
 */
export function DataGridCellList({ items, locale, title, variant = "tag", selectLabel, hint, empty }: DataGridCellListProps) {
    const t = useTranslations("DataGrid.cells");
    const outerRef = useRef<HTMLSpanElement>(null);
    const measureRef = useRef<HTMLSpanElement>(null);
    const fit = useChipFit(outerRef, measureRef, items);
    const [open, setOpen] = useState(false);
    /** Set by a mouse press inside the cell: the press opens the row, so no card until the pointer leaves. */
    const pressed = useRef(false);
    const pointerType = useRef<string>("mouse");
    const popupRef = useRef<HTMLDivElement>(null);
    const focusFirst = useRef(false);

    const actionable = items.some(hasAction);
    const needed = actionable || fit.hidden > 0 || fit.squeeze;
    const chipClass = variant === "code" ? CODE_CHIP : TAG_CHIP;

    /** Focus handed back to the cell from the card (Esc, tabbing off an end) must not reopen it. */
    const refocusing = useRef(false);
    const onOpenChange = useCallback(
        (next: boolean, details: { reason: string }) => {
            if (next && (pressed.current || !needed)) return;
            if (next && details.reason === "trigger-focus" && refocusing.current) return;
            setOpen(next);
        },
        [needed],
    );

    /** Moves focus into the card once it has rendered (keyboard: Enter / Space / ArrowDown on the cell). */
    useLayoutEffect(() => {
        if (!open || !focusFirst.current) return;
        focusFirst.current = false;
        const frame = requestAnimationFrame(() => popupRef.current?.querySelector<HTMLElement>("a, button")?.focus());
        return () => cancelAnimationFrame(frame);
    }, [open]);

    if (items.length === 0) return <>{empty ?? <MutedEmpty />}</>;

    const shown = items.slice(0, fit.shown);
    const counter = fit.hidden > 0 ? `+${formatNumber(fit.hidden, locale)}` : null;
    const summary = t("listSummary", {
        n: formatNumber(items.length, locale),
        list: items.map((item) => item.label).join("، "),
    });

    const closeToTrigger = () => {
        setOpen(false);
        refocusing.current = true;
        outerRef.current?.focus({ preventScroll: true });
        setTimeout(() => {
            refocusing.current = false;
        }, OPEN_DELAY + 50);
    };

    const onTriggerKeyDown = (event: ReactKeyboardEvent) => {
        if (!needed) return;
        if (event.key === "Enter" || event.key === " " || event.key === "ArrowDown") {
            /** The grid's row keys (Enter opens the row) must not see this one. */
            event.preventDefault();
            event.stopPropagation();
            focusFirst.current = true;
            if (open) popupRef.current?.querySelector<HTMLElement>("a, button")?.focus();
            else setOpen(true);
        }
    };

    const onPopupKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
        if (event.key === "Escape") {
            event.stopPropagation();
            closeToTrigger();
            return;
        }
        if (event.key !== "Tab") return;
        /** The card is portalled: tabbing off either end returns to the cell instead of the end of the page. */
        const focusables = [...(popupRef.current?.querySelectorAll<HTMLElement>("a, button") ?? [])];
        const edge = event.shiftKey ? focusables[0] : focusables.at(-1);
        if (edge !== undefined && document.activeElement === edge) {
            event.preventDefault();
            closeToTrigger();
        }
    };

    const chips = (
        <>
            {shown.map((item, index) => (
                <Chip
                    key={item.key}
                    variant={variant}
                    className={cn(chipClass, fit.squeeze && index === 0 ? "min-w-0 truncate" : "shrink-0")}
                >
                    {item.label}
                </Chip>
            ))}
            {counter === null ? null : <span className={COUNTER_CHIP}>{counter}</span>}
        </>
    );

    return (
        <HoverCard open={open} onOpenChange={onOpenChange}>
            <HoverCardTrigger
                delay={OPEN_DELAY}
                closeDelay={CLOSE_DELAY}
                render={
                    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- a button (with a card) or plain chips (without one); the pointer handlers only keep a row press from opening the card
                    <span
                        ref={outerRef}
                        data-slot="chip-list"
                        data-shown={fit.shown}
                        role={needed ? "button" : undefined}
                        tabIndex={needed ? 0 : undefined}
                        aria-haspopup={needed ? "dialog" : undefined}
                        aria-expanded={needed ? open : undefined}
                        className="relative flex w-full min-w-0 select-text items-center gap-1 rounded-sm outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring"
                        onPointerDown={(event) => {
                            pointerType.current = event.pointerType;
                            if (event.pointerType === "mouse") {
                                pressed.current = true;
                                setOpen(false);
                            }
                        }}
                        onPointerLeave={() => {
                            pressed.current = false;
                        }}
                        onClick={(event) => {
                            /** Touch has no hover: the tap opens the card instead of the row. */
                            const kind = (event.nativeEvent as Partial<PointerEvent>).pointerType || pointerType.current;
                            if (kind !== "touch" && kind !== "pen") return;
                            if (!needed) return;
                            event.stopPropagation();
                            pressed.current = false;
                            setOpen((current) => !current);
                        }}
                        onKeyDown={onTriggerKeyDown}
                    />
                }
            >
                <span className="sr-only">{summary}</span>
                <span aria-hidden="true" className="contents">
                    {chips}
                </span>
                {/** Every chip at its natural width plus the widest counter, laid out off-screen for {@link fitChips}. */}
                <span ref={measureRef} aria-hidden="true" className="invisible absolute start-0 top-0 flex w-max gap-1">
                    {items.map((item) => (
                        <Chip key={item.key} variant={variant} className={cn(chipClass, "shrink-0")}>
                            {item.label}
                        </Chip>
                    ))}
                    <span className={COUNTER_CHIP}>+{formatNumber(Math.max(1, items.length - 1), locale)}</span>
                </span>
            </HoverCardTrigger>
            {needed ? (
                <HoverCardContent
                    ref={popupRef}
                    align="start"
                    className="max-w-80 p-2"
                    onKeyDown={onPopupKeyDown}
                    data-no-row-open=""
                >
                    {title ? (
                        <p className="mb-1.5 flex items-center gap-1.5 font-medium text-meta">
                            {title}
                            <span className="text-muted-foreground tabular-nums">{formatNumber(items.length, locale)}</span>
                        </p>
                    ) : null}
                    {hint ? <p className="mb-1.5 text-meta text-muted-foreground">{hint}</p> : null}
                    <ul className="flex max-h-64 flex-wrap gap-1 overflow-y-auto">
                        {items.map((item) => (
                            <li key={item.key} className="inline-flex min-w-0 max-w-full items-center rounded-md bg-muted">
                                <CardChip
                                    item={item}
                                    variant={variant}
                                    chipClass={chipClass}
                                    selectLabel={selectLabel}
                                    onDone={() => setOpen(false)}
                                />
                                <OpenButton
                                    item={item}
                                    label={t("listOpen", { name: item.label })}
                                    onDone={() => setOpen(false)}
                                />
                            </li>
                        ))}
                    </ul>
                </HoverCardContent>
            ) : null}
        </HoverCard>
    );
}
DataGridCellList.displayName = "DataGridCellList";

export interface DataGridCellTagsProps {
    items: readonly string[];
    locale: Locale;
    /** The hover card's heading. */
    title?: string;
}

/** Kind 10 for plain strings (no actions): {@link DataGridCellList} with one chip per value. */
export function DataGridCellTags({ items, locale, title }: DataGridCellTagsProps) {
    return (
        <DataGridCellList
            items={items.map((label, index) => ({ key: `${index}:${label}`, label }))}
            locale={locale}
            title={title}
        />
    );
}
DataGridCellTags.displayName = "DataGridCellTags";

function hasAction(item: DataGridCellListItem): boolean {
    return item.onSelect !== undefined || item.href !== undefined || item.onOpen !== undefined || item.openHref !== undefined;
}

/** A chip's text; codes are isolated LTR so `+N` and Persian neighbours never reorder them. */
function Chip({ variant, className, children }: { variant: "tag" | "code"; className: string; children: string }) {
    if (variant === "code") {
        return (
            <bdi dir="ltr" className={className}>
                {children}
            </bdi>
        );
    }
    return <span className={className}>{children}</span>;
}

interface CardChipProps {
    item: DataGridCellListItem;
    variant: "tag" | "code";
    chipClass: string;
    selectLabel?: (label: string) => string;
    onDone: () => void;
}

/** A value in the hover card: a button (`onSelect`), a link (`href`) or plain text, wrapped onto as many lines as needed. */
function CardChip({ item, variant, chipClass, selectLabel, onDone }: CardChipProps) {
    const className = cn(chipClass, "min-w-0 max-w-full truncate");
    const text = variant === "code" ? <bdi dir="ltr">{item.label}</bdi> : item.label;
    if (item.onSelect !== undefined) {
        const select = item.onSelect;
        return (
            <button
                type="button"
                aria-label={selectLabel?.(item.label)}
                className={cn(className, ACTION_CLASS)}
                onClick={() => {
                    select();
                    onDone();
                }}
            >
                {text}
            </button>
        );
    }
    if (item.href !== undefined) {
        return (
            <Link prefetch={false} href={item.href as never} className={cn(className, ACTION_CLASS)} onClick={onDone}>
                {text}
            </Link>
        );
    }
    return <span className={className}>{text}</span>;
}

/** The small «open» button after a card chip (`onOpen` / `openHref`); nothing when the item has neither. */
function OpenButton({ item, label, onDone }: { item: DataGridCellListItem; label: string; onDone: () => void }) {
    const className = cn(
        "inline-flex size-5 shrink-0 items-center justify-center rounded-md text-muted-foreground",
        ACTION_CLASS,
    );
    const icon = <ArrowUpRight data-rtl-flip className="size-3" aria-hidden="true" />;
    if (item.onOpen !== undefined) {
        const openItem = item.onOpen;
        return (
            <button
                type="button"
                aria-label={label}
                className={className}
                onClick={() => {
                    onDone();
                    openItem();
                }}
            >
                {icon}
            </button>
        );
    }
    if (item.openHref !== undefined) {
        return (
            <Link prefetch={false} href={item.openHref as never} aria-label={label} className={className} onClick={onDone}>
                {icon}
            </Link>
        );
    }
    return null;
}

/**
 * Measures the cell and its chips and returns the {@link fitChips} decision. The first fit lands in
 * a layout effect (before paint); later ones come from one shared `ResizeObserver` that applies every
 * changed cell in a single synchronous render, so a column drag never paints a stale, clipped frame.
 */
function useChipFit(
    outerRef: RefObject<HTMLElement | null>,
    measureRef: RefObject<HTMLElement | null>,
    items: readonly DataGridCellListItem[],
): ChipFit {
    const [fit, setFit] = useState<ChipFit>(() => ({ shown: items.length, hidden: 0, squeeze: false }));
    const measure = useCallback(() => {
        const outer = outerRef.current;
        const row = measureRef.current;
        if (outer === null || row === null) return;
        const sizes = [...row.children].map((child) => child.getBoundingClientRect().width);
        const counterWidth = sizes.pop() ?? 0;
        const next = fitChips({ available: outer.getBoundingClientRect().width, widths: sizes, gap: CHIP_GAP, counterWidth });
        setFit((current) => (sameChipFit(current, next) ? current : next));
    }, [outerRef, measureRef]);

    const itemsKey = items.map((item) => item.label).join("\u0000");
    useLayoutEffect(() => {
        measure();
        const outer = outerRef.current;
        const row = measureRef.current;
        if (outer === null || row === null) return;
        const stopOuter = observeSize(outer, measure);
        /** The chips' own size changes once the web font arrives. */
        const stopRow = observeSize(row, measure);
        return () => {
            stopOuter();
            stopRow();
        };
    }, [measure, itemsKey, outerRef, measureRef]);
    return fit;
}

const sizeListeners = new Map<Element, Set<() => void>>();
let sharedObserver: ResizeObserver | null = null;

/** One observer for every list cell in the page; a batch of resized cells re-renders in one `flushSync`. */
function observeSize(element: Element, listener: () => void): () => void {
    if (typeof ResizeObserver === "undefined") return () => {};
    sharedObserver ??= new ResizeObserver((entries) => {
        const due = new Set<() => void>();
        for (const entry of entries) for (const fn of sizeListeners.get(entry.target) ?? []) due.add(fn);
        flushSync(() => {
            for (const fn of due) fn();
        });
    });
    let set = sizeListeners.get(element);
    if (set === undefined) {
        set = new Set();
        sizeListeners.set(element, set);
        sharedObserver.observe(element);
    }
    set.add(listener);
    return () => {
        const current = sizeListeners.get(element);
        current?.delete(listener);
        if (current !== undefined && current.size === 0) {
            sizeListeners.delete(element);
            sharedObserver?.unobserve(element);
        }
    };
}

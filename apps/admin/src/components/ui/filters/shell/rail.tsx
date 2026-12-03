"use client";

// oxlint-disable jsx-a11y/prefer-tag-over-role -- the category rail is an APG single-select `listbox`
// of composed `option`s (a persistent selection that drives the detail pane), not tabular or menu data;
// no native element carries these semantics.
// oxlint-disable jsx-a11y/click-events-have-key-events -- options select on click; every keyboard path is
// driven from the listbox's roving key handler below, per the composite-widget pattern.
// oxlint-disable jsx-a11y/interactive-supports-focus -- roving tabindex lives on the options; the listbox
// container is intentionally not a tab stop.

/**
 * The category rail — a `role="listbox"` composed from `Filters.RailItem`s, one per facet. The rail
 * owns the composite-widget keyboard contract (↑/↓ roving, type-ahead, Enter/forward to hand focus
 * to the detail pane) by reading its items straight from the DOM in document order, so it needs no
 * schema and no registry: composing a new `RailItem` is all it takes to extend the panel.
 */
import { directionFor, type Locale } from "@raayti/shared/i18n";
import { useLocale } from "next-intl";
import { createContext, type KeyboardEvent, type ReactElement, type ReactNode, use, useEffect, useRef } from "react";

import { ChevronEnd } from "#/icons";
import { cn } from "#/lib/utils";

import { useFiltersState } from "../filters.context";
import { ruleValueCount } from "../filters.model";

import { useShell } from "./shell-context";
import { RAIL_ITEM_SLOT } from "./use-shell-state";

/** How long the type-ahead buffer accumulates keystrokes before it resets. */
const TYPEAHEAD_TIMEOUT = 500;

const ITEM_SELECTOR = `[data-slot="${RAIL_ITEM_SLOT}"]`;

/** The category listbox; its items are enumerated from the DOM for roving keyboard navigation. */
export function FiltersRail({
    children,
    className,
    label,
}: {
    children?: ReactNode;
    className?: string;
    /** Accessible name for the listbox, e.g. "Categories". */
    label: string;
}): ReactElement {
    const shell = useShell("Rail");
    const rtl = directionFor(useLocale() as Locale) === "rtl";
    const railEl = useRef<HTMLDivElement | null>(null);

    /** The key that moves *into* the detail pane mirrors with the writing direction. */
    const forwardKey = rtl ? "ArrowLeft" : "ArrowRight";

    /** The rail's items in document order, each with its facet id and label — read fresh per keypress. */
    const items = (): { facet: string; label: string }[] => {
        const nodes = railEl.current?.querySelectorAll<HTMLElement>(ITEM_SELECTOR);
        if (nodes === undefined) return [];
        return [...nodes].map((element) => ({
            facet: element.dataset.facet ?? "",
            label: element.querySelector('[data-part="label"]')?.textContent?.toLowerCase() ?? "",
        }));
    };

    /**
     * Seed the active facet to the first item when none was given, so exactly one option is always
     * tabbable and the detail pane always has something to show.
     */
    useEffect(() => {
        if (shell.activeFacet !== null) return;
        const first = items()[0];
        if (first !== undefined) shell.setActiveFacet(first.facet);
    }, [shell]);

    /** Focus the active option only when the move came from the keyboard — never steal it on open. */
    const focusOnActive = useRef(false);
    useEffect(() => {
        if (!focusOnActive.current) return;
        focusOnActive.current = false;
        railEl.current?.querySelector<HTMLElement>(`${ITEM_SELECTOR}[data-selected]`)?.focus();
    }, [shell.activeFacet]);

    const move = (list: { facet: string }[], index: number): void => {
        const next = list[Math.max(0, Math.min(index, list.length - 1))];
        if (next === undefined) return;
        focusOnActive.current = true;
        shell.setActiveFacet(next.facet);
    };

    const typeahead = useRef<{ buffer: string; timer: ReturnType<typeof setTimeout> | undefined }>({
        buffer: "",
        timer: undefined,
    });
    useEffect(() => () => clearTimeout(typeahead.current.timer), []);

    const onType = (list: { facet: string; label: string }[], char: string): void => {
        clearTimeout(typeahead.current.timer);
        typeahead.current.buffer += char.toLowerCase();
        typeahead.current.timer = setTimeout(() => {
            typeahead.current.buffer = "";
        }, TYPEAHEAD_TIMEOUT);
        const match = list.findIndex((item) => item.label.startsWith(typeahead.current.buffer));
        if (match >= 0) move(list, match);
    };

    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
        if (event.key === "Enter" || event.key === forwardKey) {
            event.preventDefault();
            shell.focusDetail();
            return;
        }
        const list = items();
        const activeIndex = Math.max(
            0,
            list.findIndex((item) => item.facet === shell.activeFacet),
        );
        switch (event.key) {
            case "ArrowDown":
                event.preventDefault();
                move(list, activeIndex + 1);
                break;
            case "ArrowUp":
                event.preventDefault();
                move(list, activeIndex - 1);
                break;
            case "Home":
                event.preventDefault();
                move(list, 0);
                break;
            case "End":
                event.preventDefault();
                move(list, list.length - 1);
                break;
            default:
                /** A lone printable character drives type-ahead; Escape bubbles to the popover. */
                if ((event.key ?? "").length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) onType(list, event.key);
        }
    };

    return (
        <div
            ref={(element) => {
                railEl.current = element;
                shell.registerRail(element);
            }}
            role="listbox"
            aria-label={label}
            aria-orientation="vertical"
            data-slot="filters-rail"
            className={cn("flex w-44 shrink-0 flex-col gap-0.5 overflow-y-auto border-border border-e p-2", className)}
            onKeyDown={onKeyDown}
        >
            {children}
        </div>
    );
}

interface RailItemContextValue {
    facet: string;
}

const RailItemContext = createContext<RailItemContextValue | null>(null);

function useRailItem(part: string): RailItemContextValue {
    const context = use(RailItemContext);
    if (context === null) throw new Error(`Filters.RailItem.${part} must be rendered inside <Filters.RailItem>.`);
    return context;
}

/** One rail option: selecting it swaps the detail pane to its facet. */
function FiltersRailItem({
    facet,
    children,
    className,
}: {
    /** The facet id this item selects — matched by a `Filters.Facet facet="…"` in the detail pane. */
    facet: string;
    children?: ReactNode;
    className?: string;
}): ReactElement {
    const shell = useShell("RailItem");
    const selected = shell.activeFacet === facet;
    return (
        <RailItemContext value={{ facet }}>
            <div
                role="option"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                data-slot={RAIL_ITEM_SLOT}
                data-facet={facet}
                data-selected={selected ? "" : undefined}
                onClick={() => shell.activateFacet(facet)}
                className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none transition-colors",
                    "focus-visible:ring-2 focus-visible:ring-ring",
                    selected
                        ? "bg-accent font-medium text-accent-foreground"
                        : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                    className,
                )}
            >
                {children}
            </div>
        </RailItemContext>
    );
}

/** The leading glyph slot — compose your own icon inside. */
function FiltersRailItemIcon({ children, className }: { children?: ReactNode; className?: string }): ReactElement {
    return (
        <span data-part="icon" aria-hidden="true" className={cn("shrink-0 [&_svg]:size-3.5", className)}>
            {children}
        </span>
    );
}

/** The item label. Also the type-ahead target — the rail reads its text content. */
function FiltersRailItemLabel({ children, className }: { children?: ReactNode; className?: string }): ReactElement {
    return (
        <span data-part="label" className={cn("flex-1 truncate text-start", className)}>
            {children}
        </span>
    );
}

/** The facet's active-value count — rendered only when the facet has a selection. */
function FiltersRailItemCount({
    className,
    label,
}: {
    className?: string;
    /** Formats the screen-reader sentence, e.g. `(n) => \`${n} selected\``. */
    label?: (count: number) => string;
}): ReactElement | null {
    const { facet } = useRailItem("Count");
    const { draft } = useFiltersState("RailItem.Count");
    const count = ruleValueCount(draft.find((rule) => rule.field === facet));
    if (count <= 0) return null;
    return (
        <span
            data-part="count"
            className={cn(
                "grid min-w-4 place-items-center rounded-sm bg-selected px-1 text-[10px] text-selected-foreground tabular-nums",
                className,
            )}
        >
            <span aria-hidden="true">{count}</span>
            {label !== undefined ? <span className="sr-only">{label(count)}</span> : null}
        </span>
    );
}

/** The trailing chevron affordance. `ChevronEnd` carries `data-rtl-flip`, so RTL mirrors it for free. */
function FiltersRailItemChevron({ className }: { className?: string }): ReactElement {
    return <ChevronEnd data-part="chevron" aria-hidden="true" className={cn("size-3.5 shrink-0 opacity-40", className)} />;
}

export const FiltersRailItemCompound = Object.assign(FiltersRailItem, {
    Icon: FiltersRailItemIcon,
    Label: FiltersRailItemLabel,
    Count: FiltersRailItemCount,
    Chevron: FiltersRailItemChevron,
});

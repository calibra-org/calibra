"use client";

/**
 * The option-list controls. `CheckboxOptions` commits an `in` rule (multi-select), `RadioOptions`
 * an `eq` rule (single-select); both are composed from `Filters.Option` children so a consumer
 * controls the row's contents — label, count, icon — without the list knowing a schema.
 *
 * The list reads the facet's shared search query and hides non-matching rows itself, so a
 * `Filters.Search` needs no wiring beyond being inside the same facet.
 */
import { type ReactElement, type ReactNode, createContext, use, useMemo } from "react";

import { Checkbox } from "#/components/ui/checkbox";
import { MENU_ITEM_SELECTED_CLASS, MenuItemCheck } from "#/components/ui/menu-item";
import { ScrollArea } from "#/components/ui/scroll-area";
import { cn } from "#/lib/utils";

import { useFacet, useFacetSearch, normalizeForSearch } from "./use-facet";

/** How the enclosing list treats a selection, and what it currently holds. */
interface OptionsContextValue {
    mode: "multi" | "single";
    selected: ReadonlySet<string>;
    toggle: (value: string) => void;
    query: string;
}

const OptionsContext = createContext<OptionsContextValue | null>(null);

function useOptions(part: string): OptionsContextValue {
    const context = use(OptionsContext);
    if (context === null) throw new Error(`Filters.${part} must be rendered inside an options list.`);
    return context;
}

/** The values a facet's rule currently holds, as a set, whatever its operator's arity. */
function selectedValues(rule: ReturnType<typeof useFacet>["rule"]): Set<string> {
    if (rule === undefined) return new Set();
    const raw = (rule as { value?: unknown }).value;
    if (Array.isArray(raw)) return new Set(raw.map(String));
    if (raw === undefined || raw === null || raw === "") return new Set();
    return new Set([String(raw)]);
}

function OptionsList({
    mode,
    children,
    className,
}: {
    mode: "multi" | "single";
    children?: ReactNode;
    className?: string;
}): ReactElement {
    const { rule, commit, clear } = useFacet();
    const { query } = useFacetSearch();
    const selected = useMemo(() => selectedValues(rule), [rule]);

    const context = useMemo<OptionsContextValue>(
        () => ({
            mode,
            selected,
            query,
            toggle: (value) => {
                if (mode === "single") {
                    /** Re-picking the selected radio clears the facet — the "any" state needs a way back. */
                    if (selected.has(value)) clear();
                    else commit("eq", value);
                    return;
                }
                const next = new Set(selected);
                if (next.has(value)) next.delete(value);
                else next.add(value);
                /** An empty list is not a filter: the store drops the rule, restoring "any". */
                commit("in", [...next]);
            },
        }),
        [mode, selected, query, commit, clear],
    );

    return (
        <OptionsContext value={context}>
            <ScrollArea className="min-h-0 flex-1">
                <div role={mode === "multi" ? "group" : "radiogroup"} className={cn("flex flex-col p-1", className)}>
                    {children}
                </div>
            </ScrollArea>
        </OptionsContext>
    );
}

/** A multi-select list. Commits an `in` rule over the checked values. */
export function FiltersCheckboxOptions(props: { children?: ReactNode; className?: string }): ReactElement {
    return <OptionsList mode="multi" {...props} />;
}

/** A single-select list. Commits an `eq` rule; re-picking the current value clears the facet. */
export function FiltersRadioOptions(props: { children?: ReactNode; className?: string }): ReactElement {
    return <OptionsList mode="single" {...props} />;
}

const OptionContext = createContext<{ value: string } | null>(null);

/**
 * One option row. Hides itself when the facet's search query doesn't match its `label` — the list
 * stays composed, so a consumer can put anything in the row without teaching the list about it.
 */
function FiltersOption({
    value,
    label,
    children,
    className,
}: {
    /** The primitive committed to the rule. */
    value: string;
    /** Plain-text label, used for search matching and as the accessible name. */
    label: string;
    /** Row contents. Defaults to the label when omitted. */
    children?: ReactNode;
    className?: string;
}): ReactElement | null {
    const { mode, selected, toggle, query } = useOptions("Option");
    const checked = selected.has(value);

    if (query.trim() !== "" && !normalizeForSearch(label).includes(normalizeForSearch(query))) return null;

    return (
        <OptionContext value={{ value }}>
            <button
                type="button"
                // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- the row itself is the hit
                // target and carries the semantics; the `Checkbox` inside is an `aria-hidden` visual
                // indicator, so a native input here would double-announce the option.
                role={mode === "multi" ? "checkbox" : "radio"}
                aria-checked={checked}
                data-slot="filters-option"
                data-value={value}
                data-selected={checked ? "" : undefined}
                onClick={() => toggle(value)}
                className={cn(
                    "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-start text-sm outline-none transition-colors",
                    "hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                    mode === "single" && checked && MENU_ITEM_SELECTED_CLASS,
                    className,
                )}
            >
                {/** Many choices: a box at the row start. One choice: no leading indicator, a check at the end. */}
                {mode === "multi" ? (
                    <Checkbox
                        checked={checked}
                        tabIndex={-1}
                        aria-hidden="true"
                        className="pointer-events-none"
                        onCheckedChange={() => {
                            /** The row button owns the interaction; the box is a visual indicator. */
                        }}
                    />
                ) : null}
                {children ?? <span className="min-w-0 truncate">{label}</span>}
                {mode === "single" ? <MenuItemCheck selected={checked} /> : null}
            </button>
        </OptionContext>
    );
}

/**
 * The option's label. Deliberately *not* `flex-1`: in a pane this wide an expanding label strands its
 * checkbox against the far edge, and the two stop reading as one control. The label hugs the box and
 * {@link FiltersOptionCount} absorbs the free space instead.
 */
function FiltersOptionLabel({ children, className }: { children?: ReactNode; className?: string }): ReactElement {
    return <span className={cn("min-w-0 truncate", className)}>{children}</span>;
}

/** A trailing count — the number of records behind the option, pinned to the row's end. */
function FiltersOptionCount({ children, className }: { children?: ReactNode; className?: string }): ReactElement {
    return <span className={cn("ms-auto shrink-0 ps-2 text-muted-foreground text-xs tabular-nums", className)}>{children}</span>;
}

/** A leading icon slot. */
function FiltersOptionIcon({ children, className }: { children?: ReactNode; className?: string }): ReactElement {
    return (
        <span aria-hidden="true" className={cn("shrink-0 [&_svg]:size-3.5", className)}>
            {children}
        </span>
    );
}

export const FiltersOptionCompound = Object.assign(FiltersOption, {
    Label: FiltersOptionLabel,
    Count: FiltersOptionCount,
    Icon: FiltersOptionIcon,
});

/** Shown in place of the rows when a facet has nothing to offer (or search excluded everything). */
export function FiltersEmpty({ children, className }: { children?: ReactNode; className?: string }): ReactElement {
    return <p className={cn("px-3 py-6 text-center text-muted-foreground text-xs", className)}>{children}</p>;
}

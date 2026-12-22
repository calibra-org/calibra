"use client";

import { Combobox as BaseCombobox } from "@base-ui/react/combobox";
import { type ComponentProps, type ReactElement, type ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { Button } from "#/components/ui/button";
import {
    MENU_ITEM_CLASS,
    MENU_ITEM_SELECTED_CLASS,
    MENU_MOTION_CLASS,
    MenuItemCheck,
    MenuTriggerChevron,
} from "#/components/ui/menu-item";
import { ScrollArea } from "#/components/ui/scroll-area";
import { Spinner } from "#/components/ui/spinner";
import { Search } from "#/icons";
import { cn } from "#/lib/utils";

import type { ComboboxLabels, ComboboxOption } from "./combobox.types";
import { useOptionSearch } from "./use-option-search";

interface ComboboxProps {
    value: number | string | null;
    onValueChange: (next: number | string | null) => void;
    /** Async loader called with the debounced search query. Returns the option list to render. */
    onSearch: (query: string) => Promise<ComboboxOption[]>;
    /** Optional resolver to hydrate the trigger label when `value` is set but no search has run. */
    onResolve?: (ids: [number | string]) => Promise<ComboboxOption[]>;
    labels: Omit<ComboboxLabels, "remove" | "clearAll">;
    disabled?: boolean;
    /** Pre-load the option list once on mount (open + empty query). Useful for small taxonomies. */
    preload?: boolean;
    /** Optional renderer for the trigger label when a value is selected. Defaults to `option.label`. */
    renderTrigger?: (option: ComboboxOption | null) => React.ReactNode;
    /**
     * Replaces the whole trigger button (a ghost summary value instead of the outline field). Spread
     * `props` on the element; `option` is the selected one, `null` before it resolves.
     */
    renderTriggerButton?: (props: ComponentProps<"button">, option: ComboboxOption | null) => ReactElement;
    /** Replaces a row's 32px thumbnail (an avatar with initials). */
    renderOptionMedia?: (option: ComboboxOption) => ReactNode;
    /** Where the popup lines up with the trigger (default `start`). */
    align?: "start" | "end";
}

/**
 * Single-select async combobox. Shares the "do not pass `items`" rule with {@link MultiCombobox}
 * — the parent owns the search, this component owns the popup. The trigger displays the selected
 * label (or the placeholder); choosing a row sets the value and closes the popup.
 *
 * Use this for single-entity pickers (parent category, primary tag, default warehouse, …) where
 * the consumer needs to commit one selection. For multi-select use {@link MultiCombobox}.
 */
export function Combobox({
    value,
    onValueChange,
    onSearch,
    onResolve,
    labels,
    disabled = false,
    preload = false,
    renderTrigger,
    renderTriggerButton,
    renderOptionMedia,
    align = "start",
}: ComboboxProps) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [resolved, setResolved] = useState<Map<number | string, ComboboxOption>>(new Map());
    const cacheResolved = useCallback((next: ComboboxOption[]) => {
        setResolved((prev) => {
            const map = new Map(prev);
            for (const opt of next) map.set(opt.id, opt);
            return map;
        });
    }, []);

    /** Resolve the trigger label for `value` if we haven't seen it via a search yet. */
    useEffect(() => {
        if (onResolve === undefined || value === null || resolved.has(value)) return;
        let cancelled = false;
        onResolve([value]).then((opts) => {
            if (cancelled) return;
            setResolved((prev) => {
                const next = new Map(prev);
                for (const opt of opts) next.set(opt.id, opt);
                return next;
            });
        });
        return () => {
            cancelled = true;
        };
    }, [onResolve, value, resolved]);

    const { options, isPending } = useOptionSearch({
        enabled: open || preload,
        query,
        onSearch,
        onResults: cacheResolved,
    });

    const selectedOption = value !== null ? (resolved.get(value) ?? null) : null;
    const triggerLabel =
        renderTrigger !== undefined ? renderTrigger(selectedOption) : (selectedOption?.label ?? labels.placeholder);

    /** One pick per opening: a row's pointer-down and Base UI's own selection must not both report it. */
    const pickedRef = useRef(false);
    useEffect(() => {
        if (open) pickedRef.current = false;
    }, [open]);
    const pick = (entityId: number | string) => {
        if (pickedRef.current) return;
        pickedRef.current = true;
        onValueChange(entityId);
        setOpen(false);
    };

    return (
        <BaseCombobox.Root
            open={open}
            onOpenChange={setOpen}
            inputValue={query}
            onInputValueChange={(next) => setQuery(next)}
            value=""
            onValueChange={(next: unknown) => {
                /** Enter on the highlighted row: focus stays in the search input, so Base UI reports the pick here. */
                if (next !== null && typeof next === "object" && "id" in next) {
                    const option = next as ComboboxOption;
                    if (!option.disabled) pick(option.id);
                }
            }}
        >
            <BaseCombobox.Trigger
                render={(props) =>
                    renderTriggerButton !== undefined ? (
                        renderTriggerButton(props as ComponentProps<"button">, selectedOption)
                    ) : (
                        <Button
                            {...props}
                            type="button"
                            variant="outline"
                            size="sm"
                            // oxlint-disable-next-line raayti/disabled-says-why -- the trigger of a field that is disabled as a whole; its form says why
                            disabled={disabled}
                            className={cn(
                                "w-fit justify-start gap-2 border-input hover:border-input-hover",
                                selectedOption === null && "text-muted-foreground",
                            )}
                        >
                            <span className="truncate">{triggerLabel}</span>
                            <MenuTriggerChevron className="ms-auto" />
                        </Button>
                    )
                }
            />
            <BaseCombobox.Portal>
                <BaseCombobox.Positioner
                    sideOffset={4}
                    align={align}
                    side="bottom"
                    collisionPadding={16}
                    className="z-(--z-popover)"
                >
                    <BaseCombobox.Popup
                        className={cn(
                            "w-[min(20rem,calc(100vw-2rem))] min-w-(--anchor-width)",
                            "overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-popover outline-none",
                            MENU_MOTION_CLASS,
                        )}
                    >
                        <div className="flex items-center gap-2 border-border border-b px-3 py-2">
                            <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                            <BaseCombobox.Input
                                placeholder={labels.search}
                                className="h-7 flex-1 border-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                                autoFocus
                            />
                            <span className="grid size-3.5 shrink-0 place-items-center" aria-hidden="true">
                                {isPending && <Spinner size="sm" className="text-muted-foreground" />}
                            </span>
                        </div>
                        <ScrollArea className="max-h-[min(15rem,60vh)]">
                            <BaseCombobox.List className="flex flex-col gap-px p-1">
                                {options.length === 0 && !isPending ? (
                                    <BaseCombobox.Empty className="px-3 py-4 text-center text-muted-foreground text-sm">
                                        {labels.empty}
                                    </BaseCombobox.Empty>
                                ) : (
                                    options.map((opt) => {
                                        const isSelected = value === opt.id;
                                        return (
                                            <BaseCombobox.Item
                                                key={String(opt.id)}
                                                value={opt}
                                                disabled={opt.disabled}
                                                className={cn(
                                                    MENU_ITEM_CLASS,
                                                    "h-auto min-h-8 py-1.5",
                                                    isSelected && MENU_ITEM_SELECTED_CLASS,
                                                )}
                                                onPointerDown={(event) => {
                                                    event.preventDefault();
                                                    pick(opt.id);
                                                }}
                                                onKeyDown={(event) => {
                                                    if (event.key === "Enter" || event.key === " ") {
                                                        event.preventDefault();
                                                        pick(opt.id);
                                                    }
                                                }}
                                            >
                                                {renderOptionMedia !== undefined
                                                    ? renderOptionMedia(opt)
                                                    : opt.imageUrl !== undefined &&
                                                      opt.imageUrl !== null && (
                                                          // oxlint-disable-next-line nextjs/no-img-element -- lazy-loaded thumbnail of an arbitrary URL
                                                          <img
                                                              src={opt.imageUrl}
                                                              alt=""
                                                              className="size-8 shrink-0 rounded border border-border bg-muted object-cover"
                                                              loading="lazy"
                                                          />
                                                      )}
                                                <span className="flex min-w-0 flex-1 flex-col">
                                                    <span className="truncate">{opt.label}</span>
                                                    {opt.sublabel !== undefined && (
                                                        <span className="truncate font-normal text-meta text-muted-foreground">
                                                            {opt.sublabel}
                                                        </span>
                                                    )}
                                                </span>
                                                <MenuItemCheck selected={isSelected} />
                                            </BaseCombobox.Item>
                                        );
                                    })
                                )}
                            </BaseCombobox.List>
                        </ScrollArea>
                    </BaseCombobox.Popup>
                </BaseCombobox.Positioner>
            </BaseCombobox.Portal>
        </BaseCombobox.Root>
    );
}
Combobox.displayName = "Combobox";

export type { ComboboxProps };

"use client";

import { Combobox } from "@base-ui/react/combobox";
import { Check, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { type RefObject, useEffect, useRef } from "react";

import { cn } from "#/templates/bazaar/lib/cn";
import { matchesOption } from "#/templates/bazaar/lib/option-search";
import { useMediaQuery } from "#/templates/bazaar/lib/use-media-query";

import { ScrollArea } from "./scroll-area";
import type { SelectOption } from "./select";
import { Sheet } from "./sheet";

/** Where the list is a popover under its field instead of a bottom sheet (Tailwind `md`, like `Sheet`). */
const POPOVER_QUERY = "(min-width: 48rem)";

const filterOption = (option: SelectOption, query: string) => matchesOption(option.label, query);
const sameOption = (a: SelectOption, b: SelectOption) => a.value === b.value;

export interface SearchSelectPanelProps {
    /** The field's button: the popover hangs from it and the focus returns to it. */
    anchor: RefObject<HTMLButtonElement | null>;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onClosed?: () => void;
    options: SelectOption[];
    selected: SelectOption | null;
    onPick: (value: string) => void;
    title: string;
}

/**
 * The searchable list behind `SearchSelect` (Base UI Combobox), in its own chunk: a popover under the
 * field from `md`, a tall bottom sheet on phones. The first match is highlighted, so two letters and
 * Enter pick it.
 */
export default function SearchSelectPanel(props: SearchSelectPanelProps) {
    const popover = useMediaQuery(POPOVER_QUERY);
    return popover ? <PopoverPanel {...props} /> : <SheetPanel {...props} />;
}

function PopoverPanel({ anchor, open, onOpenChange, onClosed, options, selected, onPick, title }: SearchSelectPanelProps) {
    return (
        <Combobox.Root
            open={open}
            onOpenChange={onOpenChange}
            onOpenChangeComplete={(next) => {
                if (!next) onClosed?.();
            }}
            items={options}
            value={selected}
            onValueChange={(next: SelectOption | null) => {
                if (next) onPick(next.value);
            }}
            isItemEqualToValue={sameOption}
            filter={filterOption}
            autoHighlight
        >
            <Combobox.Portal>
                <Combobox.Positioner anchor={anchor} sideOffset={6} collisionPadding={12} align="start" className="z-overlay">
                    <Combobox.Popup
                        aria-label={title}
                        finalFocus={anchor}
                        className="flex max-h-[min(20rem,var(--available-height))] w-(--anchor-width) min-w-56 flex-col overflow-hidden rounded-tile border border-divider bg-surface text-foreground shadow-popover outline-none motion-popover"
                    >
                        <div className="shrink-0 border-b border-divider">
                            <SearchBox className="h-11 bg-transparent" />
                        </div>
                        <OptionList className="p-1" />
                    </Combobox.Popup>
                </Combobox.Positioner>
            </Combobox.Portal>
        </Combobox.Root>
    );
}

function SheetPanel({ open, onOpenChange, onClosed, options, selected, onPick, title }: SearchSelectPanelProps) {
    return (
        <Sheet
            open={open}
            onOpenChange={onOpenChange}
            onOpenChangeComplete={(next) => {
                if (!next) onClosed?.();
            }}
            title={title}
            /** One height whatever the search finds, so the box under the thumb never moves. */
            className="h-[88dvh]"
            bodyClassName="flex flex-col overflow-hidden p-0"
        >
            <Combobox.Root
                inline
                open
                items={options}
                value={selected}
                onValueChange={(next: SelectOption | null) => {
                    if (next) onPick(next.value);
                    onOpenChange(false);
                }}
                isItemEqualToValue={sameOption}
                filter={filterOption}
                autoHighlight
            >
                <div className="shrink-0 border-b border-divider p-3">
                    <SearchBox className="h-11 rounded-control bg-muted" />
                </div>
                <OptionList large className="p-2 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))]" />
            </Combobox.Root>
        </Sheet>
    );
}

function SearchBox({ className }: { className?: string }) {
    const t = useTranslations("bazaar.common");
    return (
        <div className="relative">
            <Search
                aria-hidden="true"
                className="pointer-events-none absolute start-3 top-1/2 size-4.5 -translate-y-1/2 text-muted-foreground"
            />
            <Combobox.Input
                aria-label={t("search")}
                placeholder={t("search")}
                enterKeyHint="done"
                autoComplete="off"
                className={cn(
                    "w-full ps-10 pe-3 text-field text-foreground outline-none placeholder:text-muted-foreground",
                    className,
                )}
            />
        </div>
    );
}

function OptionList({
    className,
    large = false,
}: {
    className?: string;
    /** Finger-sized rows (the phone sheet). */
    large?: boolean;
}) {
    const t = useTranslations("bazaar.common");
    const list = useRef<HTMLDivElement>(null);
    /** Opens on the current choice, in the middle of the list. */
    useEffect(() => {
        const box = list.current;
        const current = box?.querySelector<HTMLElement>("[data-selected]");
        if (!box || !current) return;
        box.scrollTop +=
            current.getBoundingClientRect().top - box.getBoundingClientRect().top - (box.clientHeight - current.offsetHeight) / 2;
    }, []);
    return (
        <>
            <Combobox.Empty className="px-4 text-center text-body text-muted-foreground not-empty:py-8">
                {t("noOption")}
            </Combobox.Empty>
            <ScrollArea viewportRef={list} focusable={false} fade className="flex flex-1 flex-col has-data-empty:hidden">
                <Combobox.List className={cn("outline-none", className)}>
                    {(option: SelectOption) => (
                        <Combobox.Item
                            key={option.value}
                            value={option}
                            disabled={option.disabled}
                            className={cn(
                                "flex cursor-default items-center gap-2 rounded-control px-3 text-body outline-none select-none",
                                "data-disabled:opacity-50 data-highlighted:bg-muted data-selected:font-bold data-selected:text-accent-ink",
                                large ? "h-12" : "h-10",
                            )}
                        >
                            <span className="min-w-0 flex-1 truncate">{option.label}</span>
                            <Combobox.ItemIndicator>
                                <Check aria-hidden="true" className="size-4.5" />
                            </Combobox.ItemIndicator>
                        </Combobox.Item>
                    )}
                </Combobox.List>
            </ScrollArea>
        </>
    );
}

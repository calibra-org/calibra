"use client";
/* oxlint-disable raayti/sheets-through-registry -- the phone bottom sheet is this picker's own popup (an input control), not a record or a sub-task view */

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ComponentProps, useId, useRef, useState } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "#/components/ui/popover";
import { SheetContent, SheetRoot, SheetTitle } from "#/components/ui/sheet";
import { ChevronsUpDown, Plus, Search } from "#/icons";
import { formatNumber } from "#/lib/format";
import type { PickerFilters, PickerProduct, PickerVariation, ProductPick } from "#/lib/products/product-picker";
import { useSeedPickerRows } from "#/lib/queries/product-picker";
import { MD_UP_QUERY, useMediaQuery } from "#/lib/use-media-query";
import { cn } from "#/lib/utils";

import { LazyPickerPanel, preloadPickerPanel } from "./lazy-panel";
import { POPOVER_BOX_CLASS, POPOVER_MAX_HEIGHT, popoverHeight, SHEET_BOX_CLASS } from "./panel-frame";
import { SelectedProducts } from "./selected-products";

interface CommonProps {
    /** Put on the trigger, so a `<label htmlFor>` names the field. */
    id?: string;
    /** The trigger's text («افزودن محصول…»); a sensible default per mode. */
    placeholder?: string;
    disabled?: boolean;
    /** Why a product (or, in add mode, one of its versions) cannot be picked; `null` when it can. */
    unavailable?: (product: PickerProduct, variation: PickerVariation | null) => string | null;
    /** Filters the panel opens with (e.g. in stock for order lines). */
    defaultFilters?: Partial<PickerFilters>;
    className?: string;
    "aria-label"?: string;
    "aria-labelledby"?: string;
    "aria-describedby"?: string;
    "aria-invalid"?: boolean;
}

export interface ProductPickerSelectProps extends CommonProps {
    mode?: "select";
    /** Selected product ids, in order. */
    value: number[];
    onChange: (next: number[]) => void;
    /** One product (the panel closes on pick) or many (default). */
    multiple?: boolean;
    /**
     * How the selection shows under the field: `list` (default), `sortable` (drag-and-drop order,
     * for upsells, grouped members, a collection) or `none` (the host renders its own, e.g. with
     * quantities).
     */
    display?: "list" | "sortable" | "none";
    /** Fired with each product added (its full row), for hosts that keep their own copy. */
    onPickProduct?: (product: PickerProduct) => void;
}

export interface ProductPickerAddProps extends CommonProps {
    mode: "add";
    /** Each pick: the product, and the version when `variations` is on and it has versions. */
    onAdd: (pick: ProductPick) => void;
    /** Variable products open their versions; a version is what gets added (order lines). */
    variations?: boolean;
    /** How many times each product is already in the host (shown on its row). */
    added?: ReadonlyMap<number, number>;
    /**
     * Closes the panel after each pick and moves focus to the element this returns (the new row's
     * quantity), for hosts filled in row by row. Default: the panel stays open for the next pick.
     */
    focusAfterAdd?: () => HTMLElement | null;
}

export type ProductPickerProps = ProductPickerSelectProps | ProductPickerAddProps;

const NO_ADDED: ReadonlyMap<number, number> = new Map();

/**
 * The admin's one product picker. A full-width field that opens a search panel (a popover from
 * `md` up, a bottom sheet on phones) with Persian-aware, ranked, typo-tolerant search over names,
 * SKU / GTIN, versions' codes, brands and categories; recents and best-sellers before typing;
 * in-stock / published / category filters; infinite scroll; keyboard operation.
 *
 * - `mode="select"` (default) keeps a selection of ids: chosen rows are ticked in the panel and
 *   listed under the field (drag-and-drop with `display="sortable"`).
 * - `mode="add"` hands each pick to the host and stays open for the next one (order lines, a test
 *   cart); with `variations` a variable product opens its versions first.
 *
 * Geometry is fixed from the first paint: the trigger is one height, the panel box does not depend
 * on its content, rows are one height and selected rows render as same-height skeletons until
 * their data arrives.
 */
export function ProductPicker(props: ProductPickerProps) {
    const t = useTranslations("ProductPicker");
    const locale = useLocale() as Locale;
    const desktop = useMediaQuery(MD_UP_QUERY);
    const [open, setOpenState] = useState(false);
    const [boxHeight, setBoxHeight] = useState(POPOVER_MAX_HEIGHT);
    const justAdded = useRef(false);
    const autoId = useId();
    const seed = useSeedPickerRows();

    /** The popover's height is settled when it opens and never follows its content (see {@link popoverHeight}). */
    const setOpen = (next: boolean) => {
        if (next) {
            const rect = document.getElementById(triggerId)?.getBoundingClientRect();
            if (rect) setBoxHeight(popoverHeight(rect, window.innerHeight));
        }
        setOpenState(next);
    };
    const { id, disabled = false, unavailable, defaultFilters, className } = props;
    const triggerId = id ?? autoId;
    const select = props.mode !== "add";
    const value = select ? (props as ProductPickerSelectProps).value : NO_IDS;
    const multiple = select ? ((props as ProductPickerSelectProps).multiple ?? true) : false;
    const display = select ? ((props as ProductPickerSelectProps).display ?? "list") : "none";
    const added = props.mode === "add" ? (props.added ?? NO_ADDED) : NO_ADDED;
    const variations = props.mode === "add" ? (props.variations ?? false) : false;

    const onToggle = (product: PickerProduct) => {
        if (props.mode === "add") return;
        seed([product]);
        const adding = !value.includes(product.id);
        /** The host hears about the row first, so its `onChange` can use it. */
        if (adding) props.onPickProduct?.(product);
        if (!multiple) props.onChange(adding ? [product.id] : []);
        else props.onChange(adding ? [...value, product.id] : value.filter((entry) => entry !== product.id));
    };
    const onAdd = (pick: ProductPick) => {
        if (props.mode !== "add") return;
        props.onAdd(pick);
        if (props.focusAfterAdd === undefined) return;
        justAdded.current = true;
        setOpen(false);
    };
    /** Where focus lands when the panel closes: the host's new row after a pick, else the trigger. */
    const finalFocus = () => {
        const target = justAdded.current && props.mode === "add" ? props.focusAfterAdd?.() : null;
        justAdded.current = false;
        return target ?? true;
    };

    const placeholder = props.placeholder ?? (select ? t("addProducts") : t("addProduct"));
    const count = select && multiple && display === "none" && value.length > 0 ? value.length : 0;

    const panel = open ? (
        <LazyPickerPanel
            mode={select ? "select" : "add"}
            multiple={multiple}
            selected={value}
            added={added}
            variations={variations}
            unavailable={unavailable}
            defaultFilters={defaultFilters}
            onToggle={onToggle}
            onAdd={onAdd}
            onDone={() => setOpen(false)}
            sheet={!desktop}
        />
    ) : null;

    const trigger = (triggerProps: ComponentProps<"button">) => (
        <button
            {...triggerProps}
            id={triggerId}
            type="button"
            disabled={disabled}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-label={props["aria-label"]}
            aria-labelledby={props["aria-label"] ? undefined : props["aria-labelledby"]}
            aria-describedby={props["aria-describedby"]}
            data-invalid={props["aria-invalid"] || undefined}
            onPointerEnter={preloadPickerPanel}
            onFocus={preloadPickerPanel}
            className={cn(
                "flex h-9 w-full min-w-0 items-center gap-2 rounded-md border border-input bg-field px-2.5 text-start text-ui outline-none transition-[border-color,box-shadow]",
                "hover:border-input-hover focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20",
                "aria-expanded:border-ring data-[invalid]:border-danger disabled:cursor-not-allowed disabled:opacity-60",
            )}
        >
            {select ? (
                <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            ) : (
                <Plus className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            )}
            <span className="min-w-0 flex-1 truncate text-faint">{placeholder}</span>
            {count > 0 ? (
                <span className="shrink-0 rounded-sm bg-secondary px-1.5 text-meta text-muted-foreground tabular-nums">
                    {formatNumber(count, locale)}
                </span>
            ) : null}
            <ChevronsUpDown className="size-3.5 shrink-0 text-faint" aria-hidden="true" />
        </button>
    );

    return (
        <div data-slot="product-picker" className={cn("flex min-w-0 flex-col gap-2", className)}>
            {desktop ? (
                <Popover open={open} onOpenChange={setOpen}>
                    <PopoverTrigger render={trigger} />
                    <PopoverContent
                        align="start"
                        collisionPadding={16}
                        finalFocus={finalFocus}
                        style={{ height: boxHeight }}
                        className={cn(POPOVER_BOX_CLASS, "overflow-hidden p-0")}
                    >
                        {panel}
                    </PopoverContent>
                </Popover>
            ) : (
                <>
                    {trigger({ onClick: () => setOpen(true) })}
                    <SheetRoot open={open} onOpenChange={setOpen}>
                        <SheetContent
                            side="bottom"
                            hideCloseButton
                            finalFocus={finalFocus}
                            className={cn(SHEET_BOX_CLASS, "flex flex-col p-0")}
                        >
                            <SheetTitle className="sr-only">{placeholder}</SheetTitle>
                            {panel}
                        </SheetContent>
                    </SheetRoot>
                </>
            )}
            {select && display !== "none" ? (
                <SelectedProducts
                    ids={value}
                    onChange={(props as ProductPickerSelectProps).onChange}
                    sortable={display === "sortable"}
                    disabled={disabled}
                    label={props["aria-label"] ?? placeholder}
                />
            ) : null}
        </div>
    );
}

const NO_IDS: number[] = [];

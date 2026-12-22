"use client";

import { Radio as BaseRadio } from "@base-ui/react/radio";
import { RadioGroup as BaseRadioGroup } from "@base-ui/react/radio-group";
import { type ComponentProps, createContext, type ReactNode, useContext, useId, useLayoutEffect, useRef } from "react";

import { cn } from "../lib/cn";
import { Tooltip, TooltipContent, TooltipTrigger, useTapTooltip } from "../tooltip";

type SegmentedControlVariant = "neutral" | "primary";
type SegmentedControlSize = "sm" | "md";

const AppearanceContext = createContext<{ variant: SegmentedControlVariant; size: SegmentedControlSize }>({
    variant: "neutral",
    size: "sm",
});

/** Track height per size — `sm` (28px) matches the toolbar's `sm` controls, `md` (32px) the form inputs and buttons. */
const TRACK_SIZE_CLASS: Record<SegmentedControlSize, string> = { sm: "h-7", md: "h-8" };
const ITEM_SIZE_CLASS: Record<SegmentedControlSize, string> = { sm: "h-full px-2.5", md: "h-full px-3" };

/**
 * One look (spec §6.2): a muted track with a subtle edge (so it still reads on the canvas) and the
 * selected segment lifted onto a card-coloured pill with a hairline and `shadow-xs`. A selection is never violet — the `primary` variant is deprecated and renders the same.
 */
const TRACK_CLASS = "border-border-subtle bg-muted";
const INDICATOR_CLASS = "border border-border bg-card shadow-xs dark:bg-secondary-hover";
const ITEM_CHECKED_CLASS = "data-[checked]:bg-card data-[checked]:text-foreground dark:data-[checked]:bg-secondary-hover";

export interface SegmentedControlProps<TValue extends string> extends Omit<
    ComponentProps<typeof BaseRadioGroup>,
    "value" | "defaultValue" | "onValueChange" | "className"
> {
    /** The selected segment. A segmented control always has exactly one selected value. */
    value: TValue;
    onValueChange: (value: TValue) => void;
    /** @deprecated Both values render the neutral look; a selected segment is never violet. */
    variant?: SegmentedControlVariant;
    /** `sm` (default, 28px) for toolbars of `sm` controls, `md` (32px) beside form inputs. */
    size?: SegmentedControlSize;
    className?: string;
    children: ReactNode;
}

/**
 * Pick-one control for a handful of mutually exclusive options (a report's comparison mode, a list's
 * grid / table view). Radio-group semantics from Base UI: one tab stop, arrow keys move and select
 * (mirrored under RTL through the app's `DirectionProvider`), and a token-driven focus-visible ring
 * instead of the browser's default outline.
 *
 * The selected state is a single pill that slides between segments. It is measured from the checked
 * item's box and positioned with physical offsets, so it is direction-agnostic. Until that first
 * measurement (SSR, before hydration) the checked segment paints its own fill, so there is never a
 * frame without a selection. Labels keep one font weight in both states so selecting a segment never
 * reflows its neighbours.
 *
 * ```tsx
 * <SegmentedControl aria-label={t("compare.label")} value={compare} onValueChange={setCompare}>
 *   <SegmentedControlItem value="none">{t("compare.none")}</SegmentedControlItem>
 *   <SegmentedControlItem value="previous_period">{t("compare.previousPeriod")}</SegmentedControlItem>
 * </SegmentedControl>
 * ```
 */
export function SegmentedControl<TValue extends string>({
    value,
    onValueChange,
    variant = "neutral",
    size = "sm",
    className,
    children,
    ...props
}: SegmentedControlProps<TValue>) {
    const rootRef = useRef<HTMLDivElement>(null);
    const indicatorRef = useRef<HTMLSpanElement>(null);

    useLayoutEffect(() => {
        const root = rootRef.current;
        const indicator = indicatorRef.current;
        if (root === null || indicator === null) return;
        const place = () => {
            const checked = root.querySelector<HTMLElement>('[data-slot="segmented-control-item"][data-checked]');
            if (checked === null) {
                indicator.style.opacity = "0";
                return;
            }
            indicator.style.opacity = "";
            indicator.style.width = `${checked.offsetWidth}px`;
            indicator.style.height = `${checked.offsetHeight}px`;
            indicator.style.translate = `${checked.offsetLeft}px ${checked.offsetTop}px`;
            /** Enable the slide only after the first placement, so the pill doesn't fly in from the corner. */
            if (!root.hasAttribute("data-ready")) {
                requestAnimationFrame(() => root.setAttribute("data-ready", ""));
            }
        };
        place();
        const observer = new ResizeObserver(place);
        observer.observe(root);
        for (const item of root.querySelectorAll('[data-slot="segmented-control-item"]')) observer.observe(item);
        return () => observer.disconnect();
    }, [value, children]);

    return (
        <AppearanceContext.Provider value={{ variant, size }}>
            <BaseRadioGroup
                ref={rootRef}
                data-slot="segmented-control"
                value={value}
                onValueChange={(next) => onValueChange(next as TValue)}
                className={cn(
                    "group/segmented relative isolate inline-flex w-fit contain-paint max-w-full items-center gap-0.5 rounded-md border p-0.5",
                    TRACK_CLASS,
                    TRACK_SIZE_CLASS[size],
                    className,
                )}
                {...props}
            >
                <span
                    ref={indicatorRef}
                    aria-hidden="true"
                    className={cn(
                        "pointer-events-none absolute top-0 left-0 -z-10 rounded-[5px] opacity-0 group-data-[ready]/segmented:opacity-100",
                        "group-data-[ready]/segmented:transition-[translate,width] group-data-[ready]/segmented:duration-(--duration-regular) group-data-[ready]/segmented:ease-out motion-reduce:transition-none!",
                        INDICATOR_CLASS,
                    )}
                />
                {children}
            </BaseRadioGroup>
        </AppearanceContext.Provider>
    );
}
SegmentedControl.displayName = "SegmentedControl";

export interface SegmentedControlItemProps extends Omit<ComponentProps<typeof BaseRadio.Root>, "className"> {
    className?: string;
    /** Why this segment cannot be chosen: disables it and shows the reason on hover and tap. */
    disabledReason?: ReactNode;
}

/**
 * One segment. Text segments take a short label; icon-only segments must pass `aria-label`.
 */
export function SegmentedControlItem({ disabledReason, ...props }: SegmentedControlItemProps) {
    const { open, onOpenChange, openFrom } = useTapTooltip();
    const reasonId = useId();
    if (disabledReason === undefined || disabledReason === null || disabledReason === "") return <Segment {...props} />;
    return (
        <Tooltip open={open} onOpenChange={onOpenChange}>
            <TooltipTrigger
                closeOnClick={false}
                /** Captured: a disabled radio swallows its own click. */
                onClickCapture={openFrom}
                render={
                    <Segment {...props} disabled aria-describedby={reasonId}>
                        {props.children}
                        <span id={reasonId} hidden>
                            {disabledReason}
                        </span>
                    </Segment>
                }
            />
            <TooltipContent className="max-w-64 whitespace-normal text-start leading-relaxed">{disabledReason}</TooltipContent>
        </Tooltip>
    );
}
SegmentedControlItem.displayName = "SegmentedControlItem";

function Segment({ className, children, ...props }: Omit<SegmentedControlItemProps, "disabledReason">) {
    const { size } = useContext(AppearanceContext);
    return (
        <BaseRadio.Root
            data-slot="segmented-control-item"
            className={cn(
                "inline-flex min-w-0 shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[5px] font-medium text-muted-foreground text-ui outline-none",
                "transition-[color,background-color,box-shadow] duration-(--duration-fast) ease-out motion-reduce:transition-none",
                "not-data-[checked]:hover:text-foreground focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring",
                "data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50",
                "[&_svg:not([class*='size-'])]:size-3.5 [&_svg]:pointer-events-none [&_svg]:shrink-0",
                ITEM_SIZE_CLASS[size],
                ITEM_CHECKED_CLASS,
                /** Once the sliding pill is placed it carries the fill; the item's own fill is the pre-hydration fallback. */
                "group-data-[ready]/segmented:data-[checked]:bg-transparent",
                className,
            )}
            {...props}
        >
            {children}
        </BaseRadio.Root>
    );
}

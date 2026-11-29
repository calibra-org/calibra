"use client";

import { Radio as BaseRadio } from "@base-ui/react/radio";
import { RadioGroup as BaseRadioGroup } from "@base-ui/react/radio-group";
import { cn } from "@calibra/shared";
import { type ComponentProps, createContext, type ReactNode, useContext, useLayoutEffect, useRef } from "react";

type SegmentedControlVariant = "neutral" | "primary";
type SegmentedControlSize = "sm" | "md";

const AppearanceContext = createContext<{ variant: SegmentedControlVariant; size: SegmentedControlSize }>({
    variant: "neutral",
    size: "sm",
});

/** Track height per size — `sm` matches `h-8` toolbar controls, `md` the `h-9` inputs and buttons. */
const TRACK_SIZE_CLASS: Record<SegmentedControlSize, string> = { sm: "h-8", md: "h-9" };
const ITEM_SIZE_CLASS: Record<SegmentedControlSize, string> = { sm: "h-full px-2.5", md: "h-full px-3" };

const TRACK_CLASS: Record<SegmentedControlVariant, string> = {
    neutral: "border-input bg-field",
    primary: "border-input bg-muted",
};

const INDICATOR_CLASS: Record<SegmentedControlVariant, string> = {
    neutral: "bg-accent shadow-xs",
    primary: "bg-primary shadow-xs",
};

const ITEM_CHECKED_CLASS: Record<SegmentedControlVariant, string> = {
    neutral: "data-[checked]:bg-accent data-[checked]:text-accent-foreground",
    primary: "data-[checked]:bg-primary data-[checked]:text-primary-foreground",
};

export interface SegmentedControlProps<TValue extends string> extends Omit<
    ComponentProps<typeof BaseRadioGroup>,
    "value" | "defaultValue" | "onValueChange" | "className"
> {
    /** The selected segment. A segmented control always has exactly one selected value. */
    value: TValue;
    onValueChange: (value: TValue) => void;
    /** `neutral` (accent pill on the page background) or `primary` (brand pill on a muted track). */
    variant?: SegmentedControlVariant;
    /** `sm` (default, 32px) for toolbars of `h-8` controls, `md` (36px) beside `h-9` inputs. */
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
                    TRACK_CLASS[variant],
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
                        INDICATOR_CLASS[variant],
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
}

/**
 * One segment. Text segments take a short label; icon-only segments must pass `aria-label`.
 */
export function SegmentedControlItem({ className, children, ...props }: SegmentedControlItemProps) {
    const { variant, size } = useContext(AppearanceContext);
    return (
        <BaseRadio.Root
            data-slot="segmented-control-item"
            className={cn(
                "inline-flex min-w-0 shrink-0 cursor-pointer select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-[5px] font-medium text-muted-foreground text-xs outline-none",
                "transition-[color,background-color,box-shadow] duration-(--duration-fast) ease-out motion-reduce:transition-none",
                "not-data-[checked]:hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
                "data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50",
                "[&_svg:not([class*='size-'])]:size-3.5 [&_svg]:pointer-events-none [&_svg]:shrink-0",
                ITEM_SIZE_CLASS[size],
                ITEM_CHECKED_CLASS[variant],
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
SegmentedControlItem.displayName = "SegmentedControlItem";

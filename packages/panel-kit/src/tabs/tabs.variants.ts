import { tv } from "../lib/tv";

export type TabsVariant = "default" | "line" | "ghost";

/**
 * Tabs visual variants. `default` is the pill-on-muted-track segmented control with an animated
 * pill indicator (it tweens only its geometry — never `transition-all` — and holds still under
 * reduced motion; triggers keep one font weight active or not, so selecting never reflows the row); `line` is bare tabs over a full-width bottom border with a 2px primary
 * underline indicator; `ghost` is bare tabs with a hover background and no indicator.
 *
 * Slots resolve to the className strings for each part:
 *   - list      → `<TabsList>` track wrapper
 *   - trigger   → `<TabsTrigger>` tab
 *   - indicator → `<TabsIndicator>` (suppressed entirely for `ghost`)
 */
export const tabs = tv({
    slots: {
        list: "relative inline-flex orientation-vertical:h-fit orientation-horizontal:min-h-8 w-fit orientation-vertical:flex-col items-center justify-start text-muted-foreground",
        trigger: [
            "relative z-10 inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 font-medium text-ui outline-none",
            "transition-colors duration-(--duration-fast) ease-out motion-reduce:transition-none",
            "text-muted-foreground not-[[data-disabled]]:hover:text-foreground",
            "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring focus-visible:-outline-offset-2",
            "data-[disabled]:cursor-not-allowed data-[disabled]:opacity-60",
            "orientation-vertical:w-full orientation-vertical:justify-start",
            "[&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        ].join(" "),
        indicator: [
            "absolute origin-center transition-[left,right,top,width,height] duration-(--duration-regular) ease-out motion-reduce:transition-none",
            "w-[var(--active-tab-width)] [left:var(--active-tab-left)]",
            "rtl:[left:auto] rtl:[right:var(--active-tab-right)]",
        ].join(" "),
    },
    variants: {
        variant: {
            default: {
                list: "gap-0.5 rounded-md border border-border-subtle bg-muted p-0.5",
                trigger: "h-6 data-[active]:text-foreground",
                indicator:
                    "top-[var(--active-tab-top)] h-[var(--active-tab-height)] rounded-[5px] border border-border bg-card shadow-xs dark:bg-secondary-hover",
            },
            line: {
                list: "gap-1 rounded-none bg-transparent",
                trigger: "h-9 rounded-none px-2.5 data-[active]:text-foreground",
                indicator: "bottom-[-1px] h-[2px] rounded-full bg-foreground",
            },
            ghost: {
                list: "gap-1 rounded-none bg-transparent",
                trigger: "not-[[data-disabled]]:hover:bg-accent data-[active]:bg-transparent data-[active]:text-foreground",
                indicator: "",
            },
        },
    },
    defaultVariants: { variant: "default" },
});

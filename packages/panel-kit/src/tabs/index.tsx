"use client";

import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import {
    type ComponentProps,
    type CSSProperties,
    createContext,
    type Ref,
    useContext,
    useEffect,
    useImperativeHandle,
    useState,
} from "react";

import { cn } from "../lib/cn";

import { type TabsVariant, tabs } from "./tabs.variants";

const TabsAppearanceContext = createContext<{ variant?: TabsVariant }>({});

function useTabsVariant(local?: TabsVariant): TabsVariant {
    const ctx = useContext(TabsAppearanceContext);
    return local ?? ctx.variant ?? "default";
}

export interface TabsRootProps extends ComponentProps<typeof BaseTabs.Root> {
    variant?: TabsVariant;
}

/**
 * Tier-2 tabs. Visual variants:
 *  - `default` (segmented pill on a muted track; animated pill indicator)
 *  - `line` (bare tabs over a full-width bottom border; 2px primary underline indicator)
 *  - `ghost` (bare tabs with hover background; no indicator)
 *
 * The indicator (auto-rendered inside `<TabsList>` unless `withIndicator={false}`) reads the
 * `--active-tab-{left,top,width,height}` CSS variables Base UI sets, so it tweens between
 * positions and sizes whenever the active tab changes — no manual measurement needed.
 */
export function Tabs({ variant = "default", className, children, ...props }: TabsRootProps) {
    return (
        <TabsAppearanceContext.Provider value={{ variant }}>
            <BaseTabs.Root data-slot="tabs" className={cn("flex flex-col gap-4", className)} {...props}>
                {children}
            </BaseTabs.Root>
        </TabsAppearanceContext.Provider>
    );
}
Tabs.displayName = "Tabs";

/** Width of the edge fade that hints at tabs scrolled out of view. */
const SCROLL_FADE = "1.5rem";

/**
 * Track whether a horizontally scrolling element has content hidden past its inline start or end
 * edge (RTL-aware: `scrollLeft` runs negative under `dir="rtl"`) and return a mask that fades only
 * the edges that actually hide something — the visual cue that the hidden-scrollbar strip scrolls.
 */
function useScrollFades(enabled: boolean, forwardedRef: Ref<HTMLDivElement> | undefined) {
    const [node, setNode] = useState<HTMLDivElement | null>(null);
    const [edges, setEdges] = useState({ start: false, end: false, rtl: false });

    useEffect(() => {
        if (!enabled || node === null) return;
        const measure = () => {
            const offset = Math.abs(node.scrollLeft);
            const next = {
                start: offset > 1,
                end: offset + node.clientWidth < node.scrollWidth - 1,
                rtl: getComputedStyle(node).direction === "rtl",
            };
            setEdges((prev) => (prev.start === next.start && prev.end === next.end && prev.rtl === next.rtl ? prev : next));
        };
        measure();
        node.addEventListener("scroll", measure, { passive: true });
        const observer = new ResizeObserver(measure);
        observer.observe(node);
        for (const child of Array.from(node.children)) observer.observe(child);
        return () => {
            node.removeEventListener("scroll", measure);
            observer.disconnect();
        };
    }, [enabled, node]);

    /** Expose the list element to a caller-supplied `ref` while this hook owns the callback ref. */
    useImperativeHandle(forwardedRef, () => node as HTMLDivElement, [node]);

    let style: CSSProperties | undefined;
    if (enabled && (edges.start || edges.end)) {
        const toEnd = edges.rtl ? "left" : "right";
        const startStop = edges.start ? `transparent 0, black ${SCROLL_FADE}` : "black 0";
        const endStop = edges.end ? `black calc(100% - ${SCROLL_FADE}), transparent 100%` : "black 100%";
        const mask = `linear-gradient(to ${toEnd}, ${startStop}, ${endStop})`;
        style = { maskImage: mask, WebkitMaskImage: mask };
    }
    return { setRef: setNode, style };
}

export interface TabsListProps extends ComponentProps<typeof BaseTabs.List> {
    variant?: TabsVariant;
    /** Render the {@link TabsIndicator} as a child of the list. Defaults to `true`. */
    withIndicator?: boolean;
    /**
     * When truthy, wrap the list in a full-width bottom-border div so the divider extends
     * edge-to-edge. Defaults to `true` for the `line` variant, `false` otherwise.
     */
    withBorder?: boolean | { className?: string };
    /** Extra props to forward to the auto-rendered indicator. */
    indicatorProps?: Omit<ComponentProps<typeof BaseTabs.Indicator>, "variant"> & { variant?: TabsVariant };
    /**
     * Keep the tabs on one row that scrolls sideways (hidden scrollbar) instead of growing past
     * the container, fading whichever edge hides more tabs. Use for status strips whose tab count
     * outgrows narrow viewports.
     */
    scrollable?: boolean;
}

export function TabsList({
    className,
    variant: variantProp,
    withIndicator = true,
    withBorder: withBorderProp,
    indicatorProps,
    scrollable = false,
    children,
    style,
    ref,
    ...props
}: TabsListProps) {
    const variant = useTabsVariant(variantProp);
    const { setRef: setListRef, style: fadeStyle } = useScrollFades(scrollable, ref);
    const isLine = variant === "line";
    const resolvedBorder = withBorderProp ?? isLine;
    const showBorder = resolvedBorder !== false;
    const borderClassName = typeof resolvedBorder === "object" ? resolvedBorder.className : undefined;

    const list = (
        <BaseTabs.List
            data-slot="tabs-list"
            data-variant={variant}
            className={cn(
                tabs({ variant }).list(),
                scrollable &&
                    "max-w-full flex-nowrap justify-start overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
                className,
            )}
            style={typeof style === "function" ? style : { ...fadeStyle, ...style }}
            ref={setListRef}
            {...props}
        >
            {children}
            {withIndicator && (
                <TabsIndicator
                    {...indicatorProps}
                    className={cn(scrollable && isLine && "bottom-0", indicatorProps?.className)}
                    variant={indicatorProps?.variant ?? variant}
                />
            )}
        </BaseTabs.List>
    );

    if (!showBorder) return list;
    return <div className={cn("w-full border-[hsl(var(--tabs-rule,var(--border)))] border-b", borderClassName)}>{list}</div>;
}
TabsList.displayName = "TabsList";

export interface TabsTriggerProps extends ComponentProps<typeof BaseTabs.Tab> {
    variant?: TabsVariant;
}

export function TabsTrigger({ className, variant: variantProp, ...props }: TabsTriggerProps) {
    const variant = useTabsVariant(variantProp);
    return (
        <BaseTabs.Tab
            data-slot="tabs-trigger"
            data-variant={variant}
            className={cn(tabs({ variant }).trigger(), className)}
            {...props}
        />
    );
}
TabsTrigger.displayName = "TabsTrigger";

export interface TabsIndicatorProps extends ComponentProps<typeof BaseTabs.Indicator> {
    variant?: TabsVariant;
}

export function TabsIndicator({ className, variant: variantProp, ...props }: TabsIndicatorProps) {
    const variant = useTabsVariant(variantProp);
    if (variant === "ghost") return null;
    return (
        <BaseTabs.Indicator
            data-slot="tabs-indicator"
            data-variant={variant}
            className={cn(tabs({ variant }).indicator(), className)}
            {...props}
        />
    );
}
TabsIndicator.displayName = "TabsIndicator";

export function TabsContent({ className, ...props }: ComponentProps<typeof BaseTabs.Panel>) {
    return <BaseTabs.Panel data-slot="tabs-content" className={cn("flex-1 outline-none", className)} {...props} />;
}
TabsContent.displayName = "TabsContent";

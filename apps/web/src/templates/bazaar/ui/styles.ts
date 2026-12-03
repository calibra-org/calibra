import { formatNumber } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

/**
 * Class recipes shared by the bazaar primitives. Variants are plain lookup maps (no
 * class-variance-authority); every recipe is a pure function so it is unit-tested and usable from
 * server and client components alike (a `<Link>` styled as a button uses `buttonClasses`).
 */

export type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "danger" | "danger-ghost" | "on-deal";
export type ButtonSize = "sm" | "md" | "lg";

const BUTTON_VARIANT: Record<ButtonVariant, string> = {
    primary: "bg-accent text-accent-foreground hover:bg-accent-hover",
    secondary: "bg-accent-soft text-accent-ink hover:bg-accent-soft/70",
    outline: "border border-border-strong bg-surface text-foreground hover:bg-muted",
    ghost: "text-foreground hover:bg-muted",
    danger: "bg-danger text-surface hover:bg-danger/90",
    "danger-ghost": "text-danger-ink hover:bg-danger-soft",
    "on-deal": "border border-deal-foreground/60 text-deal-foreground hover:bg-deal-foreground/10",
};

const BUTTON_SIZE: Record<ButtonSize, string> = {
    sm: "h-8 gap-1.5 px-3 text-body-sm",
    md: "h-11 gap-2 px-4 text-body",
    lg: "h-12 gap-2 px-5 text-body",
};

/** Focus ring every interactive bazaar element uses (visible on keyboard focus only). */
export const FOCUS_RING =
    "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-surface";

/**
 * Press feedback for anything a finger taps (styles.css): `control` scales a button-sized control
 * and keeps a long press from selecting its label; `card` is a gentler scale for a whole card or
 * tile (the link callout stays); `row` tints a full-width list row. Instant on press-in, quick on
 * release. Every recipe below already includes the right one; hand-built pressables use this.
 */
export const PRESSABLE = { control: "pressable", card: "pressable-card", row: "pressable-row" } as const;

export type PressableKind = keyof typeof PRESSABLE;

/** The press-feedback class for a hand-built pressable (`pressable("row")`). */
export function pressable(kind: PressableKind = "control"): string {
    return PRESSABLE[kind];
}

/** Classes for a button-looking element (`<button>`, `<Link>`, Base UI triggers). */
export function buttonClasses(
    options: { variant?: ButtonVariant; size?: ButtonSize; block?: boolean; className?: string } = {},
): string {
    const { variant = "primary", size = "md", block = false, className } = options;
    return cn(
        "inline-flex shrink-0 items-center justify-center rounded-control font-bold whitespace-nowrap",
        PRESSABLE.control,
        "disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
        FOCUS_RING,
        BUTTON_VARIANT[variant],
        BUTTON_SIZE[size],
        block && "w-full",
        className,
    );
}

export type IconButtonSize = "sm" | "md" | "lg";
export type IconButtonVariant = "ghost" | "surface" | "muted";

const ICON_BUTTON_SIZE: Record<IconButtonSize, string> = { sm: "size-8", md: "size-10", lg: "size-11" };
const ICON_BUTTON_VARIANT: Record<IconButtonVariant, string> = {
    ghost: "text-foreground hover:bg-muted",
    surface: "border border-border bg-surface text-foreground shadow-xs hover:bg-muted",
    muted: "bg-muted text-foreground hover:bg-border",
};

/** Classes for a square icon-only button. */
export function iconButtonClasses(
    options: { size?: IconButtonSize; variant?: IconButtonVariant; className?: string } = {},
): string {
    const { size = "md", variant = "ghost", className } = options;
    return cn(
        "relative inline-grid shrink-0 place-items-center rounded-full disabled:opacity-50",
        PRESSABLE.control,
        FOCUS_RING,
        ICON_BUTTON_SIZE[size],
        ICON_BUTTON_VARIANT[variant],
        className,
    );
}

export type BadgeTone = "sale" | "deal" | "fast" | "success" | "warning" | "danger" | "neutral" | "accent";

const BADGE_TONE: Record<BadgeTone, string> = {
    sale: "bg-sale text-sale-foreground",
    deal: "bg-deal text-deal-foreground",
    fast: "bg-fast text-fast-foreground",
    success: "bg-success-soft text-success-ink",
    warning: "bg-warning-soft text-warning-ink",
    danger: "bg-danger-soft text-danger-ink",
    neutral: "bg-muted text-muted-foreground",
    accent: "bg-accent-soft text-accent-ink",
};

/** Classes for a status / promo badge. */
export function badgeClasses(
    options: { tone?: BadgeTone; size?: "xs" | "sm"; shape?: "pill" | "tag"; className?: string } = {},
): string {
    const { tone = "neutral", size = "xs", shape = "pill", className } = options;
    return cn(
        "inline-flex shrink-0 items-center gap-1 font-bold whitespace-nowrap tabular-nums",
        size === "xs" ? "h-5 px-1.5 text-caption" : "h-6 px-2 text-body-sm",
        shape === "pill" ? "rounded-pill" : "rounded-[0.25rem]",
        BADGE_TONE[tone],
        className,
    );
}

/** Classes for a filter / sort / suggestion chip (32px tall). */
export function chipClasses(options: { active?: boolean; className?: string } = {}): string {
    return cn(
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-pill border px-3 text-body-sm font-medium whitespace-nowrap",
        PRESSABLE.control,
        FOCUS_RING,
        options.active
            ? "border-accent-ink/40 bg-chip-active text-accent-ink"
            : "border-border bg-chip text-foreground hover:border-border-strong hover:bg-muted",
        options.className,
    );
}

/**
 * Classes for text inputs, textareas and select triggers (44px tall). Their text is `text-field`:
 * 16px under a finger so iOS never zooms into the field, 14px under a mouse.
 */
export function fieldClasses(options: { invalid?: boolean; className?: string } = {}): string {
    return cn(
        "w-full rounded-control border bg-field px-3 text-field text-foreground transition-colors placeholder:text-muted-foreground",
        "focus-visible:border-accent-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        "disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-70",
        options.invalid ? "border-danger" : "border-border-strong",
        options.className,
    );
}

/** The display label of a count badge: the number, or `max+` past the cap; `null` hides the badge. */
export function countLabel(count: number | null | undefined, max = 99): string | null {
    if (count === null || count === undefined || !Number.isFinite(count) || count <= 0) return null;
    return count > max ? `${max}+` : String(Math.trunc(count));
}

/** {@link countLabel} in the locale's digits (`۹۹+` in Persian). */
export function localizedCountLabel(count: number | null | undefined, locale: string, max = 99): string | null {
    const text = countLabel(count, max);
    if (text === null) return null;
    return text.endsWith("+") ? `${formatNumber(Number(text.slice(0, -1)), locale)}+` : formatNumber(Number(text), locale);
}

export type ScrollAreaOrientation = "vertical" | "horizontal";
export type ScrollbarSize = "sm" | "md";

/** Edge fades (`scroll-fade-*` in `styles.css`): content dissolves toward an edge only while more lies that way. */
const SCROLL_FADE: Record<ScrollAreaOrientation, string> = {
    vertical: "scroll-fade-y",
    horizontal: "scroll-fade-x",
};

/** Classes for a `ScrollArea` viewport: the element that scrolls (Base UI hides its native bar). */
export function scrollViewportClasses(
    options: { orientation?: ScrollAreaOrientation; fade?: boolean; className?: string } = {},
): string {
    const { orientation = "vertical", fade = false, className } = options;
    return cn(
        "size-full overscroll-contain rounded-[inherit] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        orientation === "vertical" ? "overflow-x-hidden!" : "overflow-y-hidden!",
        fade && SCROLL_FADE[orientation],
        className,
    );
}

const SCROLLBAR_SIZE: Record<ScrollbarSize, Record<ScrollAreaOrientation, string>> = {
    sm: { vertical: "w-2 py-1", horizontal: "h-2 px-1" },
    md: { vertical: "w-2.5 py-1.5", horizontal: "h-2.5 px-1.5" },
};

/**
 * Classes for a `ScrollArea` scrollbar track: an overlay that takes no layout width, invisible until
 * the pointer is over the area or it scrolls, then fading out again after a beat.
 */
export function scrollbarClasses(options: { orientation?: ScrollAreaOrientation; size?: ScrollbarSize } = {}): string {
    const { orientation = "vertical", size = "sm" } = options;
    return cn(
        /** Above anything sticky inside the viewport (group titles at `z-10`), which otherwise cut the thumb into pieces. */
        "z-20 flex touch-none p-0.5 opacity-0 transition-opacity delay-500 duration-200 select-none",
        "data-hovering:opacity-100 data-hovering:delay-0 data-scrolling:opacity-100 data-scrolling:delay-0 data-scrolling:duration-75",
        orientation === "vertical" ? "justify-center" : "flex-col justify-center",
        SCROLLBAR_SIZE[size][orientation],
    );
}

/** The scrollbar thumb: a token-coloured pill that darkens while hovered or dragged. */
export const SCROLL_THUMB_CLASS =
    "rounded-pill bg-border-strong transition-colors duration-150 hover:bg-control-border active:bg-control-border data-[orientation=horizontal]:h-full data-[orientation=vertical]:w-full";

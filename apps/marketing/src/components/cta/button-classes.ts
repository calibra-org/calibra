/**
 * The page buttons' class strings (see `button.tsx`), apart from `cn` so a client island (the sign-up
 * form) can use them without shipping `tailwind-merge`: {@link plainButtonClasses} joins them as
 * they are, which is safe because the three parts never set the same property.
 */
export type ButtonVariant = "primary" | "secondary";
export type ButtonSize = "xl" | "lg" | "sm";

export const BUTTON_BASE = [
    "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full select-none mk-focus-ring",
    "transition-[background-color,border-color,color,scale] duration-(--mk-hover-out) ease-mk-hover mk-hover:duration-(--mk-hover-in)",
    "active:scale-[.97] active:duration-(--mk-hover-in) motion-reduce:transition-none",
    "disabled:pointer-events-none disabled:opacity-60",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
].join(" ");

export const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
    primary: "bg-primary text-primary-foreground mk-hover:bg-primary-hover active:bg-primary-hover",
    secondary: "border border-border bg-card text-foreground mk-hover:border-border-strong mk-hover:bg-accent active:bg-pressed",
};

export const BUTTON_SIZES: Record<ButtonSize, string> = {
    /** The sign-up's one button per screen, the height of its field. */
    xl: "h-12 px-6 text-mk-button-lg",
    lg: "h-11 px-5 text-mk-button-lg",
    sm: "h-8 px-3.5 text-mk-button-sm",
};

/** A page button's classes for a client island: the same strings as `buttonClasses`, joined without `cn`. */
export function plainButtonClasses({ variant = "primary", size = "lg" }: { variant?: ButtonVariant; size?: ButtonSize } = {}) {
    return `${BUTTON_BASE} ${BUTTON_VARIANTS[variant]} ${BUTTON_SIZES[size]}`;
}

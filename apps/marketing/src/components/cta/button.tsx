import type { ComponentPropsWithoutRef } from "react";

import { cn } from "#/lib/cn";

/**
 * The page's buttons (craft §4.1, PLAN §3.3c), hand-built: marketing never imports panel-kit, so the
 * class strings are copied from `packages/panel-kit/src/**\/button.variants.ts` (base, `primary`,
 * `outline`) and reshaped for the page. A page CTA is a full pill, so it never reads as part of the
 * admin screenshot, whose buttons are 6px; 44px large / 32px small, Vazirmatn 15 / 13 at 600.
 *
 * Hovers change tokens, not `brightness()` (which washes colour out on a light canvas), in 100ms and
 * out 150ms on ease-out-quad, behind `(hover: hover) and (pointer: fine)`. Press is `scale(.97)`.
 * This module is the only place outside the mocks where `bg-primary` may appear
 * (`raayti/marketing-violet-scope`).
 */
export type ButtonVariant = "primary" | "secondary";
export type ButtonSize = "lg" | "sm";

const BASE = [
    "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full select-none mk-focus-ring",
    "transition-[background-color,border-color,color,scale] duration-(--mk-hover-out) ease-mk-hover mk-hover:duration-(--mk-hover-in)",
    "active:scale-[.97] active:duration-(--mk-hover-in) motion-reduce:transition-none",
    "disabled:pointer-events-none disabled:opacity-60",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
].join(" ");

const VARIANTS: Record<ButtonVariant, string> = {
    primary: "bg-primary text-primary-foreground mk-hover:bg-primary-hover active:bg-primary-hover",
    secondary: "border border-border bg-card text-foreground mk-hover:border-border-strong mk-hover:bg-accent active:bg-pressed",
};

const SIZES: Record<ButtonSize, string> = {
    lg: "h-11 px-5 text-mk-button-lg",
    sm: "h-8 px-3.5 text-mk-button-sm",
};

/** The class list of a page button, for the rare element that is neither `Button` nor `ButtonLink`. */
export function buttonClasses({ variant = "primary", size = "lg" }: { variant?: ButtonVariant; size?: ButtonSize } = {}) {
    return cn(BASE, VARIANTS[variant], SIZES[size]);
}

interface ButtonStyleProps {
    variant?: ButtonVariant;
    size?: ButtonSize;
}

/** A page button that acts (submits a form, opens a dialog). Defaults to `type="button"`. */
export function Button({
    variant,
    size,
    className,
    type = "button",
    ...props
}: ButtonStyleProps & ComponentPropsWithoutRef<"button">) {
    return <button type={type} className={cn(buttonClasses({ variant, size }), className)} {...props} />;
}

/** A page button that navigates (a link styled as a pill). */
export function ButtonLink({ variant, size, className, children, ...props }: ButtonStyleProps & ComponentPropsWithoutRef<"a">) {
    return (
        <a className={cn(buttonClasses({ variant, size }), className)} {...props}>
            {children}
        </a>
    );
}

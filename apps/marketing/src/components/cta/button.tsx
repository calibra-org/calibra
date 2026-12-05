import type { ComponentPropsWithoutRef } from "react";

import { cn } from "#/lib/cn";

import { BUTTON_BASE, BUTTON_SIZES, BUTTON_VARIANTS, type ButtonSize, type ButtonVariant } from "./button-classes";

export type { ButtonSize, ButtonVariant };

/**
 * The page's buttons (craft §4.1, PLAN §3.3c), hand-built: marketing never imports panel-kit, so the
 * class strings are copied from `packages/panel-kit/src/**\/button.variants.ts` (base, `primary`,
 * `outline`) and reshaped for the page. A page CTA is a full pill, so it never reads as part of the
 * admin screenshot, whose buttons are 6px; 44px large / 32px small, Vazirmatn 15 / 13 at 600.
 *
 * Hovers change tokens, not `brightness()` (which washes colour out on a light canvas), in 100ms and
 * out 150ms on ease-out-quad, behind `(hover: hover) and (pointer: fine)`. Press is `scale(.97)`.
 * This module is the only place outside the mocks where `bg-primary` may appear
 * (`raayti/marketing-violet-scope`), with `button-classes.ts`, which holds the strings.
 *
 * `buttonClasses` is the class list of a page button, for the rare element that is neither
 * `Button` nor `ButtonLink`.
 */
/** The class list of a page button, for the rare element that is neither `Button` nor `ButtonLink`. */
export function buttonClasses({ variant = "primary", size = "lg" }: { variant?: ButtonVariant; size?: ButtonSize } = {}) {
    return cn(BUTTON_BASE, BUTTON_VARIANTS[variant], BUTTON_SIZES[size]);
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

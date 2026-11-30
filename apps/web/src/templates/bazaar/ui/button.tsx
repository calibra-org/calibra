import type { ComponentProps, ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink, type ShopLinkProps } from "#/templates/bazaar/ui/link";

import { Spinner } from "./spinner";
import {
    type ButtonSize,
    type ButtonVariant,
    buttonClasses,
    countLabel,
    type IconButtonSize,
    type IconButtonVariant,
    iconButtonClasses,
} from "./styles";

type ButtonOwnProps = {
    variant?: ButtonVariant;
    size?: ButtonSize;
    block?: boolean;
    /** Shows a spinner in place of `iconStart` and disables the button. */
    loading?: boolean;
    iconStart?: ReactNode;
    iconEnd?: ReactNode;
};

/**
 * The bazaar button. `variant`: primary (accent fill), secondary (accent-soft), outline, ghost,
 * danger-ghost, on-deal (outline on a deal band). `size`: sm 32px, md 44px, lg 48px (sticky bars).
 * Server-safe (no hooks) — pass `onClick` from a client component.
 */
export function Button({
    variant,
    size,
    block,
    loading = false,
    iconStart,
    iconEnd,
    className,
    children,
    disabled,
    type = "button",
    ...rest
}: ButtonOwnProps & ComponentProps<"button">) {
    return (
        <button
            type={type}
            disabled={disabled || loading}
            aria-busy={loading || undefined}
            className={buttonClasses({ variant, size, block, className })}
            {...rest}
        >
            {loading ? <Spinner className="size-4" /> : iconStart}
            {children}
            {iconEnd}
        </button>
    );
}

/** A locale-aware link styled as a {@link Button}. */
export function ButtonLink({
    variant,
    size,
    block,
    iconStart,
    iconEnd,
    className,
    children,
    ...rest
}: Omit<ButtonOwnProps, "loading"> & ShopLinkProps) {
    return (
        <ShopLink className={buttonClasses({ variant, size, block, className })} {...rest}>
            {iconStart}
            {children}
            {iconEnd}
        </ShopLink>
    );
}

type IconButtonOwnProps = {
    /** Accessible name (also the tooltip). Required: the button shows only an icon. */
    label: string;
    size?: IconButtonSize;
    variant?: IconButtonVariant;
    /** A count (99+ capped) or a dot in the top corner. */
    badge?: number | "dot" | null;
    children: ReactNode;
};

function CornerBadge({ badge }: { badge: number | "dot" | null | undefined }) {
    if (badge === "dot")
        return <span aria-hidden="true" className="absolute end-1.5 top-1.5 size-2 rounded-full bg-sale ring-2 ring-surface" />;
    const text = countLabel(typeof badge === "number" ? badge : null);
    if (text === null) return null;
    return (
        <span
            aria-hidden="true"
            className="absolute -end-0.5 -top-0.5 grid h-4.5 min-w-4.5 place-items-center rounded-pill bg-accent px-1 text-[0.625rem] leading-none font-bold text-accent-foreground ring-2 ring-surface tabular-nums"
        >
            {text}
        </span>
    );
}

/** A square icon-only button with a required accessible `label` and an optional corner badge. */
export function IconButton({
    label,
    size,
    variant,
    badge,
    className,
    children,
    type = "button",
    ...rest
}: IconButtonOwnProps & Omit<ComponentProps<"button">, "children">) {
    return (
        <button
            type={type}
            aria-label={label}
            title={label}
            className={iconButtonClasses({ size, variant, className })}
            {...rest}
        >
            {children}
            <CornerBadge badge={badge} />
        </button>
    );
}

/** A locale-aware link styled as an {@link IconButton}. */
export function IconLink({
    label,
    size,
    variant,
    badge,
    className,
    children,
    ...rest
}: IconButtonOwnProps & Omit<ShopLinkProps, "children">) {
    return (
        <ShopLink aria-label={label} title={label} className={cn(iconButtonClasses({ size, variant }), className)} {...rest}>
            {children}
            <CornerBadge badge={badge} />
        </ShopLink>
    );
}

import { cn } from "@calibra/shared";
import type { ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "soft" | "danger";
export type ButtonSize = "sm" | "md" | "lg" | "icon" | "icon-sm";

const VARIANTS: Record<ButtonVariant, string> = {
    primary: "bg-accent text-accent-foreground shadow-xs hover:bg-accent-hover active:translate-y-px",
    secondary: "bg-foreground text-background hover:opacity-90 active:translate-y-px",
    outline:
        "border border-border-strong bg-surface text-foreground hover:border-foreground/40 hover:bg-muted active:translate-y-px",
    ghost: "text-foreground hover:bg-muted",
    soft: "bg-accent-soft text-accent-ink hover:bg-accent/15",
    danger: "bg-danger text-accent-foreground hover:brightness-110 active:translate-y-px",
};

const SIZES: Record<ButtonSize, string> = {
    sm: "h-9 gap-1.5 rounded-md px-3 text-sm",
    md: "h-11 gap-2 rounded-lg px-5 text-sm",
    lg: "h-12 gap-2 rounded-lg px-6 text-base",
    icon: "size-10 rounded-lg",
    "icon-sm": "size-8 rounded-md",
};

/** The class string of a button — shared by `<Button>` and link-styled-as-button call sites. */
export function buttonClass(variant: ButtonVariant = "primary", size: ButtonSize = "md", extra?: string): string {
    return cn(
        "inline-flex shrink-0 items-center justify-center font-semibold whitespace-nowrap select-none",
        "transition-[background-color,border-color,color,opacity,transform,box-shadow] duration-150",
        "focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring",
        "disabled:pointer-events-none disabled:opacity-45 aria-disabled:pointer-events-none aria-disabled:opacity-45",
        VARIANTS[variant],
        SIZES[size],
        extra,
    );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: ButtonVariant;
    size?: ButtonSize;
    /** Shows a spinner and disables the button (the label stays, so the button never changes width abruptly). */
    loading?: boolean;
    children: ReactNode;
}

/** The storefront's button. Hand-written on purpose: the shop's design language is its own. */
export function Button({
    variant = "primary",
    size = "md",
    loading = false,
    className,
    children,
    disabled,
    type = "button",
    ...rest
}: ButtonProps) {
    return (
        <button
            type={type}
            className={buttonClass(variant, size, className)}
            disabled={disabled || loading}
            aria-busy={loading || undefined}
            {...rest}
        >
            {loading ? <Spinner /> : null}
            {children}
        </button>
    );
}

/** A small inline spinner that inherits the text colour. */
export function Spinner({ className }: { className?: string }) {
    return (
        <span
            aria-hidden="true"
            className={cn(
                "inline-block size-4 shrink-0 animate-spin rounded-full border-2 border-current border-e-transparent",
                className,
            )}
        />
    );
}

import { cn } from "@calibra/shared";
import type { ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "outline" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

const VARIANTS: Record<ButtonVariant, string> = {
    primary: "bg-accent text-accent-foreground hover:brightness-110 active:brightness-95 shadow-sm",
    secondary: "bg-muted text-foreground hover:bg-border/70",
    ghost: "text-foreground hover:bg-muted",
    outline: "border border-border bg-background text-foreground hover:border-accent hover:text-accent",
    danger: "bg-danger text-accent-foreground hover:brightness-110",
};

const SIZES: Record<ButtonSize, string> = {
    sm: "h-9 px-3 text-sm gap-1.5 rounded-xl",
    md: "h-11 px-5 text-sm gap-2 rounded-2xl",
    lg: "h-13 px-7 text-base gap-2 rounded-2xl",
};

/** The class string of a button — shared by `<Button>` and link-styled-as-button call sites. */
export function buttonClass(variant: ButtonVariant = "primary", size: ButtonSize = "md", extra?: string): string {
    return cn(
        "inline-flex items-center justify-center font-semibold whitespace-nowrap transition duration-150 select-none",
        "disabled:pointer-events-none disabled:opacity-50",
        VARIANTS[variant],
        SIZES[size],
        extra,
    );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: ButtonVariant;
    size?: ButtonSize;
    /** Shows a spinner and disables the button. */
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
                "inline-block size-4 animate-spin rounded-full border-2 border-current border-e-transparent",
                className,
            )}
        />
    );
}

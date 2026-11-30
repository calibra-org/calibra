import type { ComponentProps, ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { fieldClasses } from "./styles";

/**
 * A labelled form row: label, the control (children), then a hint or an error. The error is
 * announced (`role="alert"`) and the control should carry `aria-invalid` + `aria-describedby`
 * pointing at `${htmlFor}-message`.
 */
export function Field({
    label,
    htmlFor,
    hint,
    error,
    optional,
    children,
    className,
}: {
    label: ReactNode;
    htmlFor: string;
    hint?: ReactNode;
    error?: ReactNode;
    /** Text shown after the label for optional fields (e.g. "(optional)"). */
    optional?: ReactNode;
    children: ReactNode;
    className?: string;
}) {
    return (
        <div className={cn("flex flex-col gap-1.5", className)}>
            <label htmlFor={htmlFor} className="text-body-sm font-bold text-foreground">
                {label}
                {optional ? <span className="ms-1 font-normal text-muted-foreground">{optional}</span> : null}
            </label>
            {children}
            {error ? (
                <p id={`${htmlFor}-message`} role="alert" className="text-body-sm text-danger-ink">
                    {error}
                </p>
            ) : hint ? (
                <p id={`${htmlFor}-message`} className="text-body-sm text-muted-foreground">
                    {hint}
                </p>
            ) : null}
        </div>
    );
}

/**
 * A 44px text input. `invalid` paints the error border and sets `aria-invalid`. Use `dir="ltr"` +
 * `inputMode="numeric"` for phone and postal code fields.
 */
export function Input({ invalid, className, ...rest }: { invalid?: boolean } & ComponentProps<"input">) {
    return (
        <input
            aria-invalid={invalid || undefined}
            className={fieldClasses({ invalid, className: cn("h-11", className) })}
            {...rest}
        />
    );
}

/** A multi-line text field (min 6rem, grows with `rows`). */
export function Textarea({ invalid, className, ...rest }: { invalid?: boolean } & ComponentProps<"textarea">) {
    return (
        <textarea
            aria-invalid={invalid || undefined}
            className={fieldClasses({ invalid, className: cn("min-h-24 resize-none py-2.5 leading-7", className) })}
            {...rest}
        />
    );
}

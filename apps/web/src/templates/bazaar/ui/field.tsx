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
 * A 44px text input. `invalid` paints the error border and sets `aria-invalid`. Its text is 16px on
 * touch screens (`text-field`), so focusing it never zooms the page. Give every field the keyboard
 * it needs: `type` + `inputMode` (`tel`, `numeric`, `email`, `search`), `autoComplete` (`tel`,
 * `postal-code`, `given-name`, `one-time-code`, …) and `enterKeyHint` (`next` inside a form,
 * `done` / `search` / `send` on its last field). Use `dir="ltr"` for phone and postal code fields.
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

/**
 * A text input with inline adornments — a leading word or icon (`start`) and a trailing unit
 * (`end`, e.g. the currency) — laid out in one bordered row, so the value gets exactly the space
 * the adornments leave (no absolutely-placed suffix overlapping long numbers). The row is a
 * `<label>`: clicking an adornment focuses the input. Name the input with `aria-label` (or
 * `aria-labelledby`) when the adornments alone are not a full label.
 */
export function AdornedInput({
    start,
    end,
    invalid,
    className,
    inputClassName,
    ...rest
}: {
    start?: ReactNode;
    end?: ReactNode;
    invalid?: boolean;
    className?: string;
    inputClassName?: string;
} & Omit<ComponentProps<"input">, "className">) {
    return (
        <label
            className={cn(
                "flex h-11 w-full cursor-text items-center gap-2 rounded-control border bg-field px-3 text-body-sm text-muted-foreground transition-[border-color,box-shadow]",
                "focus-within:border-accent-ink focus-within:ring-2 focus-within:ring-ring",
                "has-disabled:cursor-not-allowed has-disabled:bg-muted has-disabled:opacity-70",
                invalid ? "border-danger" : "border-border-strong hover:border-control-border",
                className,
            )}
        >
            {start ? <span className="shrink-0">{start}</span> : null}
            <input
                aria-invalid={invalid || undefined}
                className={cn(
                    "h-full min-w-0 flex-1 bg-transparent text-field text-foreground outline-none placeholder:text-muted-foreground",
                    inputClassName,
                )}
                {...rest}
            />
            {end ? <span className="shrink-0">{end}</span> : null}
        </label>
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

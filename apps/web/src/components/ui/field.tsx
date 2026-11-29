import { cn } from "@calibra/shared";
import { Check, ChevronDown, CircleAlert } from "lucide-react";
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

const CONTROL = cn(
    "w-full rounded-lg border border-border-strong bg-field px-3.5 text-sm text-foreground shadow-xs",
    "placeholder:text-muted-foreground transition-[border-color,box-shadow] outline-none",
    "hover:border-foreground/30 focus:border-accent-ink focus:ring-4 focus:ring-ring",
    "disabled:cursor-not-allowed disabled:opacity-60",
    "aria-invalid:border-danger aria-invalid:focus:ring-danger/25",
);

/** A labelled form row: label, control, optional hint, optional error (announced to screen readers). */
export function Field({
    label,
    htmlFor,
    hint,
    error,
    optionalLabel,
    className,
    children,
}: {
    label: ReactNode;
    htmlFor: string;
    hint?: ReactNode;
    error?: string | null;
    optionalLabel?: string;
    className?: string;
    children: ReactNode;
}) {
    return (
        <div className={cn("flex flex-col gap-1.5", className)}>
            <label htmlFor={htmlFor} className="text-sm font-medium text-foreground">
                {label}
                {optionalLabel ? <span className="ms-1.5 text-xs font-normal text-muted-foreground">{optionalLabel}</span> : null}
            </label>
            {children}
            {error ? (
                <p id={`${htmlFor}-error`} role="alert" className="flex items-start gap-1.5 text-xs leading-5 text-danger-ink">
                    <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                    {error}
                </p>
            ) : hint ? (
                <p id={`${htmlFor}-hint`} className="text-xs leading-5 text-muted-foreground">
                    {hint}
                </p>
            ) : null}
        </div>
    );
}

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
    return <input className={cn(CONTROL, "h-11", className)} {...rest} />;
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
    return <textarea className={cn(CONTROL, "min-h-28 py-2.5 leading-7", className)} {...rest} />;
}

/** A native `<select>` (keyboard + screen-reader behaviour for free) with a drawn chevron. */
export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
    return (
        <span className={cn("relative block", className)}>
            <select className={cn(CONTROL, "h-11 cursor-pointer appearance-none pe-10")} {...rest}>
                {children}
            </select>
            <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute end-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
        </span>
    );
}

/** A checkbox with its label — the whole row is the hit target; the box is drawn, not the UA default. */
export function Checkbox({
    label,
    hint,
    className,
    ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { label: ReactNode; hint?: ReactNode }) {
    return (
        <label className={cn("group flex cursor-pointer items-center gap-3 py-1.5 text-sm text-foreground", className)}>
            <span className="relative grid size-5 shrink-0 place-items-center">
                <input
                    type="checkbox"
                    className="peer size-5 cursor-pointer appearance-none rounded-sm border border-border-strong bg-field transition checked:border-accent checked:bg-accent group-hover:border-foreground/40 focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none"
                    {...rest}
                />
                <Check
                    aria-hidden="true"
                    strokeWidth={3}
                    className="pointer-events-none absolute size-3.5 text-accent-foreground opacity-0 transition peer-checked:opacity-100"
                />
            </span>
            <span className="flex-1">{label}</span>
            {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
        </label>
    );
}

/**
 * A selectable card wrapping a radio (delivery rates, payment methods). The radio stays in the DOM
 * for keyboard and screen readers; the card shows the selected state with the accent ring.
 */
export function RadioCard({
    checked,
    className,
    children,
    ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { checked: boolean; children: ReactNode }) {
    return (
        <label
            className={cn(
                "flex cursor-pointer items-start gap-3 rounded-lg border bg-surface p-4 transition",
                checked
                    ? "border-accent-ink ring-1 ring-accent-ink"
                    : "border-border-strong hover:border-foreground/35 hover:bg-muted/60",
                rest.disabled && "cursor-not-allowed opacity-60",
                className,
            )}
        >
            <span className="relative mt-0.5 grid size-5 shrink-0 place-items-center">
                <input
                    type="radio"
                    checked={checked}
                    className="peer size-5 cursor-pointer appearance-none rounded-full border border-border-strong bg-field transition checked:border-accent-ink checked:border-[6px] focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none"
                    {...rest}
                />
            </span>
            <span className="min-w-0 flex-1">{children}</span>
        </label>
    );
}

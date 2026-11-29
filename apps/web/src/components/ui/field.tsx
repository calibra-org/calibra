import { cn } from "@calibra/shared";
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

const CONTROL =
    "w-full rounded-2xl border border-border bg-background px-4 text-sm text-foreground placeholder:text-muted-foreground transition outline-none focus:border-accent focus:ring-4 focus:ring-accent/15 aria-invalid:border-danger";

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
                {optionalLabel ? <span className="ms-1 text-xs font-normal text-muted-foreground">({optionalLabel})</span> : null}
            </label>
            {children}
            {error ? (
                <p id={`${htmlFor}-error`} role="alert" className="text-xs text-danger">
                    {error}
                </p>
            ) : hint ? (
                <p id={`${htmlFor}-hint`} className="text-xs text-muted-foreground">
                    {hint}
                </p>
            ) : null}
        </div>
    );
}

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
    return <input className={cn(CONTROL, "h-12", className)} {...rest} />;
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
    return <textarea className={cn(CONTROL, "min-h-28 py-3 leading-7", className)} {...rest} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
    return (
        <select className={cn(CONTROL, "h-12 appearance-none bg-no-repeat pe-10", className)} {...rest}>
            {children}
        </select>
    );
}

/** A checkbox with its label — the whole row is the hit target. */
export function Checkbox({ label, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) {
    return (
        <label className={cn("flex cursor-pointer items-center gap-3 rounded-xl py-1.5 text-sm text-foreground", className)}>
            <input type="checkbox" className="size-5 shrink-0 rounded-md border-border accent-(--color-accent)" {...rest} />
            <span>{label}</span>
        </label>
    );
}

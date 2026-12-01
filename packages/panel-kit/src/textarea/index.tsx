import type { ComponentProps } from "react";

import { cn } from "../lib/cn";

export interface TextareaProps extends ComponentProps<"textarea"> {}

/** Native `<textarea>` styled to match the admin's form-field language. */
export function Textarea({ className, ...props }: TextareaProps) {
    return (
        <textarea
            data-slot="textarea"
            className={cn(
                "flex min-h-16 w-full min-w-0 rounded-md border border-input bg-field px-2.5 py-1.5 text-ui outline-none transition-[color,box-shadow,border-color] pointer-coarse:text-base",
                "placeholder:text-faint",
                "hover:border-ring/40",
                "focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20",
                "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-60",
                "aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40",
                className,
            )}
            {...props}
        />
    );
}
Textarea.displayName = "Textarea";

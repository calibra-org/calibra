import type { ComponentProps } from "react";

import { cn } from "../lib/cn";

export interface InputProps extends ComponentProps<"input"> {}

/**
 * Native `<input>` styled to match the admin's form-field language. `aria-invalid` flips the
 * border + focus ring to the destructive tone — pair with `<Field error=…>` in tier 3 for the
 * label + helper text bundle.
 */
export function Input({ className, type, ...props }: InputProps) {
    return (
        <input
            type={type}
            data-slot="input"
            className={cn(
                "flex h-8 w-full min-w-0 rounded-md border border-input bg-field px-2.5 py-1 text-ui outline-none transition-[color,box-shadow,border-color] pointer-coarse:h-9 pointer-coarse:text-base",
                "selection:bg-primary selection:text-primary-foreground placeholder:text-faint",
                "file:inline-flex file:h-6 file:border-0 file:bg-transparent file:font-medium file:text-foreground file:text-ui",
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
Input.displayName = "Input";

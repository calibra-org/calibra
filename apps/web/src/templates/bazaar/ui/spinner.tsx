import { cn } from "#/templates/bazaar/lib/cn";

/** A small indeterminate spinner (decorative; pair it with `aria-busy` on the busy element). */
export function Spinner({ className }: { className?: string }) {
    return (
        <span
            aria-hidden="true"
            className={cn(
                "inline-block size-5 shrink-0 animate-spin rounded-full border-2 border-current border-e-transparent opacity-80",
                className,
            )}
        />
    );
}

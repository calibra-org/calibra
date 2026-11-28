import { cn } from "#/lib/utils";

interface SlugChipProps {
    value: string;
    className?: string;
}

/**
 * Muted monospace LTR chip for a taxonomy slug / code. One presentation across the brands, tags,
 * categories, and attributes lists — no leading slash, isolated LTR so a Latin slug never
 * reorders or truncates from the wrong end under RTL.
 */
export function SlugChip({ value, className }: SlugChipProps) {
    return (
        <code
            dir="ltr"
            title={value}
            className={cn(
                "inline-block max-w-full truncate rounded bg-muted px-1.5 py-0.5 align-middle font-mono text-muted-foreground text-xs",
                className,
            )}
        >
            {value.length > 0 ? value : "—"}
        </code>
    );
}

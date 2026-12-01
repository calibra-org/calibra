import { cn } from "#/lib/utils";

interface SlugChipProps {
    value: string;
    className?: string;
}

/**
 * A taxonomy slug / code in the list rows of brands, tags, categories and attributes: the UI font
 * (never monospace — it breaks Persian letter joins), muted, isolated LTR with `<bdi>` so a Latin slug
 * never reorders or truncates from the wrong end under RTL. No leading slash.
 */
export function SlugChip({ value, className }: SlugChipProps) {
    return (
        <bdi
            dir="ltr"
            title={value}
            className={cn("inline-block max-w-full truncate align-middle text-muted-foreground text-ui", className)}
        >
            {value.length > 0 ? value : "—"}
        </bdi>
    );
}

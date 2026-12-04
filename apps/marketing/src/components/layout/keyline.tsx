import { cn } from "#/lib/cn";

/**
 * The engraved divider between bands (Linear): an ink hairline over a white one, full bleed, never
 * inside the column. Seven on the whole page, no more (PLAN §3.3a). Decorative: the bands it
 * separates are already sections with headings, so it is hidden from assistive technology.
 */
export function Keyline({ className }: { className?: string }) {
    return <div aria-hidden className={cn("mk-keyline w-full", className)} />;
}

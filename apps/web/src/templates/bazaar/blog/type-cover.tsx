import { cn } from "../lib/cn";

/**
 * The cover of a post without a picture: quiet editorial art in the shop's accent, never text. A
 * soft accent wash, a fine diagonal hatch and two concentric arcs bleeding off the end corner, so a
 * coverless card keeps the grid's rhythm without printing its title twice (the card's own kicker
 * and title follow it) or showing a letter tile. `seed` (the post id) turns the arcs, so two
 * coverless posts side by side do not look identical. Sized from its own box (`@container`, `cqi`):
 * the same art on a thumbnail, a card and a lead. Decorative, hidden from assistive tech; fills a
 * positioned box.
 */
export function TypeCover({ seed = 0, className }: { seed?: number; className?: string }) {
    const variant = Math.abs(seed) % 3;
    return (
        <span
            aria-hidden="true"
            className={cn(
                "@container absolute inset-0 overflow-hidden bg-accent-soft select-none",
                "bg-[image:repeating-linear-gradient(135deg,transparent_0_11px,color-mix(in_oklch,var(--color-accent)_9%,transparent)_11px_12px)]",
                className,
            )}
        >
            <span
                className={cn(
                    "absolute aspect-square rounded-full border-[1.5px] border-accent/25",
                    variant === 0 && "-end-[22cqi] -bottom-[38cqi] w-[95cqi]",
                    variant === 1 && "-start-[18cqi] -top-[42cqi] w-[90cqi]",
                    variant === 2 && "-end-[30cqi] -top-[30cqi] w-[80cqi]",
                )}
            />
            <span
                className={cn(
                    "absolute aspect-square rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklch,var(--color-accent)_22%,transparent),transparent)]",
                    variant === 0 && "-end-[6cqi] -bottom-[22cqi] w-[62cqi]",
                    variant === 1 && "-start-[4cqi] -top-[26cqi] w-[58cqi]",
                    variant === 2 && "-end-[14cqi] -top-[14cqi] w-[48cqi]",
                )}
            />
            <span className="absolute inset-0 bg-linear-to-t from-accent/10 to-transparent" />
        </span>
    );
}

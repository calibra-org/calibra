import { type VariantProps } from "tailwind-variants";

import { tv } from "../lib/tv";

export type SheetSide = "start" | "end" | "top" | "bottom";

/** Width presets for `start` / `end` sheets (spec §6.9): 400 / 480 (default `md`) / 560 / 640px. */
export type SheetSize = "sm" | "md" | "lg" | "xl" | "full";

/**
 * Max inline size per preset, exposed so stacked-sheet hosts can do width math (the buried-layer peek
 * subtracts the top layer's width) without duplicating the scale.
 */
export const SHEET_SIZE_WIDTH: Record<SheetSize, string> = {
    sm: "25rem",
    md: "30rem",
    lg: "35rem",
    xl: "40rem",
    full: "none",
};

/**
 * Sheet variants. `side` is logical (`start` / `end` flip per RTL).
 *
 * Motion uses the individual `translate` property (Tailwind v4 `translate-x-*`) so the resting
 * position can carry a stack *peek*: the popup reads `--sheet-peek` (unset → `0px`) and slides that far
 * away from its docked edge, which lets a buried layer of a sheet stack stay visible as a strip under
 * the layers above it. `data-[starting-style]` / `data-[ending-style]` override the resting translate
 * with the fully-off-screen position, so enter / exit are unaffected by the peek. Under RTL the sign of
 * both flips via the `rtl:` variants (compound `rtl:data-*` variants sort after, so they still win).
 *
 * Timing matches the modal dialog and the backdrop: enter on the overlay spring
 * (`--duration-overlay`, `ease-overlay`), exit shorter (`--duration-quick`, `ease-out`) so a dismissal
 * gets out of the way. `prefers-reduced-motion` fades the sheet in place instead of sliding it.
 *
 * Width comes from `--sheet-width` (set by `SheetContent` from `size` / `width`), so a caller's
 * `className="max-w-xl"` still overrides it through tailwind-merge.
 */
export const sheetContent = tv({
    base: [
        "group/sheet fixed z-(--z-overlay) flex min-h-0 flex-col bg-dialog text-dialog-foreground shadow-modal outline-none",
        "transition-[translate,opacity] duration-(--duration-overlay) ease-overlay",
        "data-[ending-style]:duration-(--duration-quick) data-[ending-style]:ease-out",
        /** `!`: the per-side `rtl:data-*` translates sort after `motion-reduce:` and would otherwise win. */
        "motion-reduce:transition-opacity motion-reduce:data-[starting-style]:translate-none! motion-reduce:data-[ending-style]:translate-none!",
        "motion-reduce:data-[starting-style]:opacity-0 motion-reduce:data-[ending-style]:opacity-0",
    ].join(" "),
    variants: {
        side: {
            end: [
                "inset-y-0 end-0 h-full w-full max-w-(--sheet-width)",
                "border-0 [border-inline-start-width:1px]",
                "translate-x-[calc(-1*var(--sheet-peek,0px))] rtl:translate-x-[var(--sheet-peek,0px)]",
                "data-[ending-style]:translate-x-full data-[starting-style]:translate-x-full",
                "rtl:data-[ending-style]:-translate-x-full rtl:data-[starting-style]:-translate-x-full",
            ].join(" "),
            start: [
                "inset-y-0 start-0 h-full w-full max-w-(--sheet-width)",
                "border-0 [border-inline-end-width:1px]",
                "translate-x-[var(--sheet-peek,0px)] rtl:translate-x-[calc(-1*var(--sheet-peek,0px))]",
                "data-[ending-style]:-translate-x-full data-[starting-style]:-translate-x-full",
                "rtl:data-[ending-style]:translate-x-full rtl:data-[starting-style]:translate-x-full",
            ].join(" "),
            top: "inset-x-0 top-0 max-h-[90dvh] border-b data-[ending-style]:-translate-y-full data-[starting-style]:-translate-y-full",
            bottom: "inset-x-0 bottom-0 max-h-[90dvh] border-t data-[ending-style]:translate-y-full data-[starting-style]:translate-y-full",
        },
    },
    defaultVariants: { side: "end" },
});

export type SheetContentVariants = VariantProps<typeof sheetContent>;

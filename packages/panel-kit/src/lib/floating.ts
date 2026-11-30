/**
 * Shared motion + layering for every anchored floating surface (popover, dropdown menu, select, hover
 * card, tooltip), so they all open and close the same way.
 *
 * - Grows from the anchor via `origin-(--transform-origin)` (Base UI computes it per side).
 * - Animates `opacity` + the individual `scale` property only. Tailwind v4's `scale-*` writes `scale`,
 *   not `transform`, so it must be paired with `transition-[opacity,scale]` — a
 *   `transition-[…transform]` list would silently snap the scale.
 * - Exit is faster than enter (`--duration-fast` vs `--duration-quick`): dismissals should get out of
 *   the way.
 * - `data-[instant]` (Base UI sets it for keyboard-driven / grouped opens and for sibling hand-offs)
 *   drops the transition entirely; `prefers-reduced-motion` keeps the fade and drops the scale.
 */
export const FLOATING_MOTION_CLASS = [
    "origin-(--transform-origin)",
    "transition-[opacity,scale] duration-(--duration-quick) ease-out",
    "data-[starting-style]:scale-95 data-[starting-style]:opacity-0",
    "data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[ending-style]:duration-(--duration-fast)",
    "data-[instant]:transition-none",
    "motion-reduce:transition-opacity motion-reduce:data-[starting-style]:scale-none motion-reduce:data-[ending-style]:scale-none",
].join(" ");

/**
 * Layer for floating positioners. `--z-popover` sits above the modal layer, so a menu, select or
 * tooltip opened from inside a sheet or dialog stacks above it instead of behind its backdrop.
 */
export const FLOATING_LAYER_CLASS = "z-(--z-popover)";

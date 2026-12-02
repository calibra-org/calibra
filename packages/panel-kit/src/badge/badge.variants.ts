import { type VariantProps } from "tailwind-variants";

import { tv } from "../lib/tv";

/**
 * Badge variants (spec: `apps/admin/docs/design-system.md` §6.7). Calm by default: colour lives in a
 * 6px dot or a faint tint, never a solid fill.
 *
 * - `secondary` (**default**) — the neutral label / chip (guest, type, variants): grey fill, muted text.
 *   With a `tone` it becomes the **attention pill** (out of stock, payment failed): the tone's
 *   `-subtle` step with step-11 text, the same classes in both themes. At most one per row.
 * - `dot` — the **status pill**: hairline outline, plain text, a leading 6px dot in the tone colour,
 *   no fill. Add `tinted` for the borderless tinted pill (the tone's `-subtle` fill and text, no
 *   stroke) the admin uses; the dot then reads the optional `--{tone}-dot` hook.
 * - `outline` — a hairline label; a tone only colours its text.
 * - `primary` — the filled violet count (the notification dot). `default` is its deprecated alias.
 *   With a tone it is the solid count badge (`bg-{tone}-solid`).
 * - `destructive` — shorthand for the danger attention pill (no longer a solid red slab).
 */
export const badgeVariants = tv({
    base: [
        "inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden whitespace-nowrap rounded-sm border px-1.5 font-medium text-meta",
        "transition-colors focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring focus-visible:outline-offset-2",
        "[&>svg]:pointer-events-none [&>svg]:size-3",
    ],
    variants: {
        variant: {
            primary: "border-transparent bg-primary text-primary-foreground [a&]:hover:bg-primary-hover",
            /** @deprecated Renamed `primary`. Kept as an alias for one release. */
            default: "border-transparent bg-primary text-primary-foreground [a&]:hover:bg-primary-hover",
            secondary: "border-transparent bg-secondary text-muted-foreground [a&]:hover:bg-secondary-hover",
            outline: "border-border text-foreground [a&]:hover:bg-accent",
            destructive: "rounded-full border-transparent bg-danger-subtle px-2 text-danger",
        },
        tone: {
            default: "",
            info: "",
            success: "",
            warning: "",
            danger: "",
        },
        dot: {
            true: "gap-1.5 rounded-full border-border bg-transparent px-2 text-foreground",
            false: "",
        },
        /** Opt-in (admin): with `dot`, a borderless pill tinted by its tone instead of a hairline outline. */
        tinted: {
            true: "",
            false: "",
        },
    },
    compoundVariants: [
        { variant: ["primary", "default"], tone: "info", class: "bg-info-solid text-info-foreground" },
        { variant: ["primary", "default"], tone: "success", class: "bg-success-solid text-success-foreground" },
        { variant: ["primary", "default"], tone: "warning", class: "bg-warning-solid text-warning-foreground" },
        { variant: ["primary", "default"], tone: "danger", class: "bg-danger-solid text-danger-foreground" },
        {
            variant: "secondary",
            tone: ["info", "success", "warning", "danger"],
            dot: false,
            class: "rounded-full px-2",
        },
        { variant: "secondary", tone: "info", dot: false, class: "bg-info-subtle text-info" },
        { variant: "secondary", tone: "success", dot: false, class: "bg-success-subtle text-success" },
        { variant: "secondary", tone: "warning", dot: false, class: "bg-warning-subtle text-warning" },
        { variant: "secondary", tone: "danger", dot: false, class: "bg-danger-subtle text-danger" },
        { dot: true, tinted: true, class: "border-transparent bg-secondary text-muted-foreground" },
        { dot: true, tinted: true, tone: "info", class: "bg-info-subtle text-info" },
        { dot: true, tinted: true, tone: "success", class: "bg-success-subtle text-success" },
        { dot: true, tinted: true, tone: "warning", class: "bg-warning-subtle text-warning" },
        { dot: true, tinted: true, tone: "danger", class: "bg-danger-subtle text-danger" },
        { variant: "outline", tone: "info", dot: false, class: "text-info" },
        { variant: "outline", tone: "success", dot: false, class: "text-success" },
        { variant: "outline", tone: "warning", dot: false, class: "text-warning" },
        { variant: "outline", tone: "danger", dot: false, class: "text-danger" },
    ],
    defaultVariants: { variant: "secondary", tone: "default", dot: false, tinted: false },
});

export type BadgeVariants = VariantProps<typeof badgeVariants>;

import { type VariantProps } from "tailwind-variants";

import { tv } from "../lib/tv";

/**
 * Button variants (spec: `apps/admin/docs/design-system.md` §5). `variant` is the action's rank,
 * `tone` colours it, `size` sets the density.
 *
 * - `primary` — the ONE main action of a view (and each dialog's confirm). Opt-in: write
 *   `variant="primary"` on purpose; `raayti/single-primary-action` allows one per module. A disabled
 *   primary renders with the outline look (spec §5.1 (9)), so the violet itself says "you have changes".
 * - `secondary` — **the default**. A subtle fill for embedded commits, card actions, empty states.
 * - `outline` — standalone header / toolbar commands (Export, Filters), a demoted workbench create.
 *   Filled white (`bg-card`) so it stays crisp on the tinted canvas.
 * - `ghost` — top bar, row actions, icon buttons, Cancel, overflow `…`.
 * - `destructive` — the confirm of a destructive dialog only (`variant="primary" tone="danger"` is the same).
 * - `link` — inline actions in prose.
 *
 * `default` is the deprecated name of `primary`, kept as an alias for one release; the lint rule
 * reports it with an autofix.
 */
export const buttonVariants = tv({
    base: [
        "inline-flex select-none items-center justify-center whitespace-nowrap rounded-md font-medium text-ui outline-none",
        "transition-colors duration-150 hover:duration-0 motion-reduce:transition-none",
        "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring focus-visible:outline-offset-2",
        "disabled:pointer-events-none disabled:opacity-60",
        /** Twins of the `disabled:` looks for a button that explains itself (`disabledReason`): it must keep pointer events. */
        "aria-disabled:cursor-default aria-disabled:opacity-60",
        "aria-invalid:border-danger aria-invalid:ring-danger/20",
        "[&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0",
    ],
    variants: {
        variant: {
            primary: [
                "bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-hover",
                "disabled:border disabled:border-border-strong disabled:bg-card disabled:text-disabled disabled:opacity-100",
                "aria-disabled:border aria-disabled:border-border-strong aria-disabled:bg-card aria-disabled:text-disabled aria-disabled:opacity-100",
            ],
            /** @deprecated Renamed `primary`. Kept as an alias for one release. */
            default: [
                "bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-hover",
                "disabled:border disabled:border-border-strong disabled:bg-card disabled:text-disabled disabled:opacity-100",
                "aria-disabled:border aria-disabled:border-border-strong aria-disabled:bg-card aria-disabled:text-disabled aria-disabled:opacity-100",
            ],
            secondary: "bg-secondary text-secondary-foreground hover:bg-secondary-hover data-[popup-open]:bg-secondary-hover",
            outline:
                "border border-[hsl(var(--button-border,var(--border-strong)))] bg-card text-foreground hover:bg-[hsl(var(--button-hover,var(--secondary)))] data-[popup-open]:bg-[hsl(var(--button-hover,var(--secondary)))]",
            ghost: "text-foreground hover:bg-accent active:bg-pressed data-[popup-open]:bg-accent",
            link: "h-auto px-0 text-link underline-offset-4 hover:underline has-[>svg]:px-0",
            destructive: "bg-danger-solid text-danger-foreground hover:bg-danger-solid-hover active:bg-danger-solid-hover",
        },
        tone: {
            default: "",
            success: "",
            warning: "",
            danger: "",
        },
        /**
         * Re-based density (§4.3): `sm` 28px is the top bar / page header / toolbar size, `md` 32px
         * (default) forms and dialog footers, `lg` 36px signed-out pages and the onboarding wizard
         * only. Under a coarse pointer every control moves up one step.
         */
        size: {
            xs: "h-6 gap-1 px-2 text-meta has-[>svg]:px-1.5 pointer-coarse:h-7 [&_svg:not([class*='size-'])]:size-3.5",
            sm: "h-7 gap-1.5 px-2.5 has-[>svg]:px-2 pointer-coarse:h-8",
            md: "h-8 gap-1.5 px-3 has-[>svg]:px-2.5 pointer-coarse:h-9",
            lg: "h-9 gap-2 px-4 text-body has-[>svg]:px-3",
            icon: "size-8 pointer-coarse:size-9",
            "icon-sm": "size-7 pointer-coarse:size-8",
            "icon-xs": "size-6 pointer-coarse:size-7 [&_svg:not([class*='size-'])]:size-3.5",
        },
    },
    compoundVariants: [
        {
            variant: ["primary", "default"],
            tone: "success",
            class: "bg-success-solid text-success-foreground hover:bg-success-solid-hover active:bg-success-solid-hover",
        },
        {
            variant: ["primary", "default"],
            tone: "warning",
            class: "bg-warning-solid text-warning-foreground hover:bg-warning-solid-hover active:bg-warning-solid-hover",
        },
        {
            variant: ["primary", "default"],
            tone: "danger",
            class: "bg-danger-solid text-danger-foreground hover:bg-danger-solid-hover active:bg-danger-solid-hover",
        },
        { variant: "secondary", tone: "success", class: "text-success" },
        { variant: "secondary", tone: "warning", class: "text-warning" },
        { variant: "secondary", tone: "danger", class: "text-danger" },
        {
            variant: "outline",
            tone: "success",
            class: "border-success-border text-success hover:bg-success-subtle hover:text-success",
        },
        {
            variant: "outline",
            tone: "warning",
            class: "border-warning-border text-warning hover:bg-warning-subtle hover:text-warning",
        },
        {
            variant: "outline",
            tone: "danger",
            class: "border-danger-border text-danger hover:bg-danger-subtle hover:text-danger",
        },
        {
            variant: "ghost",
            tone: "success",
            class: "text-success hover:bg-success-subtle hover:text-success active:bg-success-subtle",
        },
        {
            variant: "ghost",
            tone: "warning",
            class: "text-warning hover:bg-warning-subtle hover:text-warning active:bg-warning-subtle",
        },
        {
            variant: "ghost",
            tone: "danger",
            class: "text-danger hover:bg-danger-subtle hover:text-danger active:bg-danger-subtle",
        },
        { variant: "link", tone: "success", class: "text-success" },
        { variant: "link", tone: "warning", class: "text-warning" },
        { variant: "link", tone: "danger", class: "text-danger" },
    ],
    defaultVariants: { variant: "secondary", tone: "default", size: "md" },
});

export type ButtonVariants = VariantProps<typeof buttonVariants>;

/**
 * The rank a rendered button carries in `data-variant` — what the dev-only primary-action audit and
 * Playwright count. The deprecated `default` reports as `primary`; a toned fill (`primary` +
 * `danger`, `destructive`) reports as `destructive` / its tone, never as the page's primary.
 */
export function buttonRank(variant: ButtonVariants["variant"], tone: ButtonVariants["tone"]): string {
    const resolved = variant ?? "secondary";
    const isFill = resolved === "primary" || resolved === "default";
    if (isFill && tone !== undefined && tone !== "default") return tone === "danger" ? "destructive" : tone;
    return isFill ? "primary" : resolved;
}

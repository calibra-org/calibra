import { tv } from "../lib/tv";

/**
 * Card slots. The root's shadow reads the optional `--card-shadow` hook (the admin sets `none`: its
 * cards separate by the hairline alone) and falls back to `--shadow-xs-value`. Each slot is a callable that returns the resolved className for that part; pass
 * `{ class: callerClass }` to merge a caller override on top.
 */
export const card = tv({
    slots: {
        root: "flex flex-col gap-3 rounded-lg border border-border bg-card p-4 text-card-foreground shadow-(--card-shadow,var(--shadow-xs-value))",
        header: "@container/card-header grid auto-rows-min grid-rows-[auto_auto] items-start gap-1.5 has-[data-slot=card-action]:grid-cols-[1fr_auto] [.border-b]:pb-3",
        title: "font-semibold text-body",
        description: "text-meta text-muted-foreground",
        action: "col-start-2 row-span-2 row-start-1 self-start justify-self-end",
        body: "",
        footer: "flex items-center [.border-t]:pt-3",
    },
    variants: {
        tone: {
            default: {},
            success: { root: "border-success-border", title: "text-success" },
            warning: { root: "border-warning-border", title: "text-warning" },
            danger: { root: "border-danger-border", title: "text-danger" },
            info: { root: "border-info-border", title: "text-info" },
        },
    },
    defaultVariants: { tone: "default" },
});

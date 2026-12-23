import { cn } from "#/templates/bazaar/lib/cn";

/** The deliver-to control's box per variant, shared with the placeholder the cached shell shows. */
export function deliverToClasses(variant: "chip" | "line"): string {
    return cn(
        "inline-flex min-w-0 items-center gap-1.5 rounded-control text-body-sm",
        variant === "chip" ? "h-8 px-2" : "h-7 w-full",
    );
}

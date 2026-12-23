import { cn } from "#/templates/bazaar/lib/cn";

/** `chip`: icon, "deliver to …" and a chevron on one line. `tile`: a pin over the city's name, as tall as the phone search. */
export type DeliverToVariant = "chip" | "tile";

/** The deliver-to control's box per variant, shared with the placeholder the cached shell shows. */
export function deliverToClasses(variant: DeliverToVariant): string {
    return variant === "chip"
        ? "inline-flex h-8 min-w-0 items-center gap-1.5 rounded-control px-2 text-body-sm"
        : /** The box is wider than its content looks, so the tap target reaches the screen edge. */
          cn(
              "-me-2 flex h-11 w-17 shrink-0 flex-col items-center justify-center gap-0.5 rounded-control px-1",
              "text-caption leading-4",
          );
}

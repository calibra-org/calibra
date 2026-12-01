import { cn } from "#/lib/utils";

/** How a taxonomy inspector paints its outer surface. */
export type InspectorVariant = "card" | "plain";

/**
 * Outer-surface classes for a taxonomy inspector `<form>`. `card` (default) is the standalone
 * panel used in the management-page aside; `plain` drops the border / shadow / background / padding
 * for hosts that already supply the chrome — notably the taxonomy detail sheet, whose
 * `SheetContent` is itself the panel. Centralising this keeps brand / category / tag inspectors
 * visually identical across both surfaces and avoids a card-inside-a-sheet double border.
 */
export function inspectorFormClassName(variant: InspectorVariant = "card"): string {
    return cn("flex h-full flex-col gap-5", variant === "card" && "rounded-lg border border-border bg-card p-4");
}

/**
 * The design-system inspector panel (spec §6.4), the shape the tag inspector uses: no padding of its
 * own — its header (`h-11 px-4 border-b`), body (`p-4`) and footer (`px-4 py-3 border-t`) carry it.
 * `card` is the 360px aside's hairline card; `plain` sits inside the detail sheet's own chrome.
 */
export function inspectorPanelClassName(variant: InspectorVariant = "card"): string {
    return cn("flex h-full min-h-0 flex-col", variant === "card" && "rounded-lg border border-border bg-card");
}

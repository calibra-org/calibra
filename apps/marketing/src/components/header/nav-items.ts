import type { Anchor } from "#/lib/anchors";

/**
 * The header's in-page links, in reading order, shared by the desktop nav and the mobile sheet.
 * `label` is a key of the `nav` namespace in `messages/fa.json`.
 */
export const NAV_ITEMS = [
    { anchor: "features", label: "features" },
    { anchor: "paymentShipping", label: "paymentShipping" },
    { anchor: "faq", label: "faq" },
] as const satisfies readonly { anchor: Anchor; label: string }[];

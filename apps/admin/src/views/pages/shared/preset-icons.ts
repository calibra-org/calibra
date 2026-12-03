import type { ComponentType, SVGProps } from "react";

import { FileText, Lock, MessageSquare, Phone, ReceiptText, Sparkles, Store, Truck, Undo2 } from "#/icons";
import type { PagePresetKey } from "#/lib/queries/pages";

/** One icon per page preset, shared by the create page and the recommended-pages dialog. */
export const PRESET_ICONS: Record<PagePresetKey, ComponentType<SVGProps<SVGSVGElement>>> = {
    blank: FileText,
    about: Store,
    contact: Phone,
    faq: MessageSquare,
    terms: ReceiptText,
    privacy: Lock,
    returns: Undo2,
    shipping: Truck,
    landing: Sparkles,
};

import type { ReactNode } from "react";

import { ClientMessages } from "#/lib/i18n/client-messages";

/**
 * Personal and per request (it reads the shopper's cookies): never part of the cached shell, so this
 * segment may block while it renders. The chrome around it still comes from the cached layouts.
 */
export const instant = false;

/** The cart's client copy. */
export default function CartLayout({ children }: { children: ReactNode }) {
    return <ClientMessages segment="cart">{children}</ClientMessages>;
}

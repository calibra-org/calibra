import type { ReactNode } from "react";

import { ClientMessages } from "#/lib/i18n/client-messages";

/** The cart's client copy. */
export default function CartLayout({ children }: { children: ReactNode }) {
    return <ClientMessages segment="cart">{children}</ClientMessages>;
}

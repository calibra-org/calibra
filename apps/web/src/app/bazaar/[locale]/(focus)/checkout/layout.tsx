import type { ReactNode } from "react";

import { ClientMessages } from "#/lib/i18n/client-messages";

/** The checkout's client copy, its success and failure pages included. */
export default function CheckoutLayout({ children }: { children: ReactNode }) {
    return <ClientMessages segment="checkout">{children}</ClientMessages>;
}

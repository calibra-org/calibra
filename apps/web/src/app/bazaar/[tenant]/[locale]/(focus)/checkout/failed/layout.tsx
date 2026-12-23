import type { ReactNode } from "react";

import { ClientMessages } from "#/lib/i18n/client-messages";

/** The failed / confirming page's client copy. */
export default function Layout({ children }: { children: ReactNode }) {
    return <ClientMessages segment="checkout">{children}</ClientMessages>;
}

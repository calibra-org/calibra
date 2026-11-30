import type { ReactNode } from "react";

import { ClientMessages } from "#/lib/i18n/client-messages";

/** The product page's client copy (buy box, alerts, reviews), its review page included. */
export default function ProductLayout({ children }: { children: ReactNode }) {
    return <ClientMessages segment="product">{children}</ClientMessages>;
}

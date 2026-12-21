import type { ReactNode } from "react";

import { ClientMessages } from "#/lib/i18n/client-messages";

/** The payable link's client copy. */
export default function SalesInvoiceLayout({ children }: { children: ReactNode }) {
    return <ClientMessages segment="invoice">{children}</ClientMessages>;
}

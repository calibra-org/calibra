import type { ReactNode } from "react";

import { ClientMessages } from "#/lib/i18n/client-messages";

/** The listing's client copy (filters, sort, results). */
export default function CollectionLayout({ children }: { children: ReactNode }) {
    return <ClientMessages segment="listing">{children}</ClientMessages>;
}

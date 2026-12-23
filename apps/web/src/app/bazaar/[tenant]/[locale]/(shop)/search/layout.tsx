import type { ReactNode } from "react";

import { ClientMessages } from "#/lib/i18n/client-messages";

/** The listing's client copy. */
export default function SearchLayout({ children }: { children: ReactNode }) {
    return <ClientMessages segment="listing">{children}</ClientMessages>;
}

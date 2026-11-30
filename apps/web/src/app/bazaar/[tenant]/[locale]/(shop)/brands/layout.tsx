import type { ReactNode } from "react";

import { ClientMessages } from "#/lib/i18n/client-messages";

/** The brand directory's client copy. */
export default function BrandsLayout({ children }: { children: ReactNode }) {
    return <ClientMessages segment="listing">{children}</ClientMessages>;
}

import type { ReactNode } from "react";

import { ClientMessages } from "#/lib/i18n/client-messages";

/** A category's client copy (its listing, or its landing). */
export default function CategoryLayout({ children }: { children: ReactNode }) {
    return <ClientMessages segment="category">{children}</ClientMessages>;
}

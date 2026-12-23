import type { ReactNode } from "react";

import { ClientMessages } from "#/lib/i18n/client-messages";

/** The review form's client copy. */
export default function Layout({ children }: { children: ReactNode }) {
    return <ClientMessages segment="product">{children}</ClientMessages>;
}

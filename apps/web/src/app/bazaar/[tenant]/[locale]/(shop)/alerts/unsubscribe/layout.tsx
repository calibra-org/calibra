import type { ReactNode } from "react";

import { ClientMessages } from "#/lib/i18n/client-messages";

/** The alert unsubscribe page's client copy. */
export default function AlertsUnsubscribeLayout({ children }: { children: ReactNode }) {
    return <ClientMessages segment="auth">{children}</ClientMessages>;
}

import type { ReactNode } from "react";

import { ClientMessages } from "#/lib/i18n/client-messages";

/** The e-mail verification page's client copy. */
export default function VerifyEmailLayout({ children }: { children: ReactNode }) {
    return <ClientMessages segment="auth">{children}</ClientMessages>;
}

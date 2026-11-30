import type { ReactNode } from "react";

import { ClientMessages } from "#/lib/i18n/client-messages";

/** The sign-in page's client copy (OTP). */
export default function LoginLayout({ children }: { children: ReactNode }) {
    return <ClientMessages segment="auth">{children}</ClientMessages>;
}

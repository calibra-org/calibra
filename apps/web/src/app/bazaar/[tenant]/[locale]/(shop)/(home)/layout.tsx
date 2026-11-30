import type { ReactNode } from "react";

import { ClientMessages } from "#/lib/i18n/client-messages";

/** The home's client copy (the hero) on top of the shell's. */
export default function HomeLayout({ children }: { children: ReactNode }) {
    return <ClientMessages segment="home">{children}</ClientMessages>;
}

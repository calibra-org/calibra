import type { ReactNode } from "react";

import { ClientMessages } from "#/lib/i18n/client-messages";

/**
 * The home's client copy (the hero) on top of the shell's. No `fallback`, and no `loading.tsx` beside
 * it, on purpose: the page waits only for the shop's shell and design, which the chrome around it has
 * already read, so it arrives with the header, and each section that loads something streams into
 * its own placeholder (`HomeView`). A skeleton of the whole page would only hide what is ready.
 */
export default function HomeLayout({ children }: { children: ReactNode }) {
    return <ClientMessages segment="home">{children}</ClientMessages>;
}

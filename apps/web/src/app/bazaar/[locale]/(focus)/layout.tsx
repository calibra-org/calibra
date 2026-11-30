import type { ReactNode } from "react";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { FocusHeader } from "#/templates/bazaar/shell/focus-header";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";

/** Focused flows (checkout and its results, sign-in): the minimal header only. */
export default async function FocusLayout({ children }: { children: ReactNode }) {
    const { brand } = await getBazaarShell();
    return (
        <ClientMessages segment="focus">
            <FocusHeader brand={brand} />
            <main id="main" className="min-h-[70dvh]">
                {children}
            </main>
        </ClientMessages>
    );
}

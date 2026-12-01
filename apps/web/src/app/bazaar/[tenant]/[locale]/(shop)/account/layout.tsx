import type { ReactNode } from "react";

import { getProfile } from "#/lib/account-data";
import { getMe } from "#/lib/data";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { LiveHole } from "#/lib/live-hole";
import { AccountIdentity, AccountIdentitySkeleton } from "#/templates/bazaar/account/parts";
import { AccountShell } from "#/templates/bazaar/account/shell";

/**
 * The account area's frame, part of the cached page shell (docs/performance.md §12): the sidebar's
 * section list renders at once and the shopper's name streams into it, so moving into or between
 * account pages is instant. Every page is a `ShopperHole` that reads the session and sends a guest
 * (or an expired session) to the OTP sign-in, coming back to that page; a request without any session
 * cookie never gets here (the proxy answers it with a 307 to the sign-in, `lib/account-gate.ts`).
 */
export default function AccountLayout({ children }: { children: ReactNode }) {
    return (
        <ClientMessages segment="account">
            <AccountShell
                identity={
                    <LiveHole fallback={<AccountIdentitySkeleton />}>
                        <IdentityHole />
                    </LiveHole>
                }
            >
                {children}
            </AccountShell>
        </ClientMessages>
    );
}

/** The sidebar's identity: the profile's name and phone, the session's as a fallback. */
async function IdentityHole() {
    const [me, profile] = await Promise.all([getMe(), getProfile().catch(() => null)]);
    return (
        <AccountIdentity
            firstName={profile?.first_name ?? me?.customer?.first_name ?? ""}
            lastName={profile?.last_name ?? me?.customer?.last_name ?? ""}
            phone={profile?.phone ?? me?.customer?.phone ?? null}
        />
    );
}

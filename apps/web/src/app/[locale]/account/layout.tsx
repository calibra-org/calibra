import type { ReactNode } from "react";

import { AccountIdentity, AccountIdentitySkeleton } from "#/components/account/account-identity";
import { AccountMobileBar, AccountNav } from "#/components/account/account-nav";
import { getProfile } from "#/lib/account-data";
import { getMe } from "#/lib/data";
import { LiveHole } from "#/lib/live-hole";

/**
 * Account shell: the Digikala-style rail on desktop (identity card above the section list), the
 * menu on the overview page and a one-tap "back to account" bar on phones. Nothing here waits for
 * the shopper: the rail renders at once and the name streams into it (a live hole), and every page
 * is a `ShopperHole` that sends a guest or an expired session to the OTP sign-in, coming back to
 * that page (a request without any session cookie gets the proxy's 307 first). Nothing here is
 * printed (the invoice page prints on its own).
 */
export default function AccountLayout({ children }: { children: ReactNode }) {
    return (
        <div className="grid gap-6 lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-8">
            <aside className="hidden lg:block print:hidden" data-account-aside>
                <div className="sticky top-24 overflow-hidden rounded-xl border border-border bg-surface">
                    <LiveHole fallback={<AccountIdentitySkeleton className="border-b border-border p-4" />}>
                        <IdentityHole />
                    </LiveHole>
                    <AccountNav className="p-2 ps-4" />
                </div>
            </aside>
            <div className="min-w-0">
                <AccountMobileBar />
                {children}
            </div>
        </div>
    );
}

/** The rail's identity: the profile's name and phone, the session's as a fallback. */
async function IdentityHole() {
    const [me, profile] = await Promise.all([getMe(), getProfile().catch(() => null)]);
    return (
        <AccountIdentity
            firstName={profile?.first_name ?? me?.customer?.first_name ?? ""}
            lastName={profile?.last_name ?? me?.customer?.last_name ?? ""}
            phone={profile?.phone ?? me?.customer?.phone ?? null}
            className="border-b border-border p-4"
        />
    );
}

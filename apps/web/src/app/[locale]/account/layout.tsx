import { setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";

import { AccountIdentity } from "#/components/account/account-identity";
import { AccountMobileBar, AccountNav } from "#/components/account/account-nav";
import { getProfile } from "#/lib/account-data";
import { getMe } from "#/lib/data";
import { redirect } from "#/lib/i18n/navigation";

/**
 * Account shell: signed-in only (otherwise → OTP login, coming back here). Desktop gets the
 * Digikala-style rail — identity card (name, phone, edit) above the section list; phones get the
 * menu on the overview page and a one-tap "back to account" bar everywhere else. Nothing here is
 * printed (the invoice page prints on its own).
 */
export default async function AccountLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const me = await getMe();
    if (!me) {
        redirect({ href: "/login?next=%2Faccount", locale });
    }
    const profile = await getProfile().catch(() => null);
    return (
        <div className="grid gap-6 lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-8">
            <aside className="hidden lg:block print:hidden" data-account-aside>
                <div className="sticky top-24 overflow-hidden rounded-xl border border-border bg-surface">
                    <AccountIdentity
                        firstName={profile?.first_name ?? me?.customer?.first_name ?? ""}
                        lastName={profile?.last_name ?? me?.customer?.last_name ?? ""}
                        phone={profile?.phone ?? me?.customer?.phone ?? null}
                        className="border-b border-border p-4"
                    />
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

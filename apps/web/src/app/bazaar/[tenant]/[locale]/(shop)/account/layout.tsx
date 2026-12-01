import { setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";

import { getProfile } from "#/lib/account-data";
import { getMe } from "#/lib/data";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { redirect } from "#/lib/i18n/navigation";
import { AccountShell } from "#/templates/bazaar/account/shell";

/**
 * Personal and per request (it reads the shopper's cookies): never part of the cached shell, so this
 * segment may block while it renders. The chrome around it still comes from the cached layouts.
 */
export const instant = false;

/**
 * The account area's auth gate (same rule as the default template): signed-in only, otherwise to
 * the OTP sign-in, coming back to the account. Signed in, every page sits in the account shell
 * (desktop sidebar with the shopper's identity; phones get per-page toolbars).
 */
export default async function AccountLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const me = await getMe();
    if (!me) redirect({ href: "/login?next=%2Faccount", locale });
    const profile = await getProfile().catch(() => null);
    return (
        <ClientMessages segment="account">
            <AccountShell
                identity={{
                    firstName: profile?.first_name ?? me?.customer?.first_name ?? "",
                    lastName: profile?.last_name ?? me?.customer?.last_name ?? "",
                    phone: profile?.phone ?? me?.customer?.phone ?? null,
                }}
            >
                {children}
            </AccountShell>
        </ClientMessages>
    );
}

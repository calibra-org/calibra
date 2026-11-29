import { setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";

import { getMe } from "#/lib/data";
import { redirect } from "#/lib/i18n/navigation";

/**
 * The account area's auth gate (same rule as the default template): signed-in only, otherwise to
 * the OTP sign-in, coming back to the account. The account shell (sidebar / mobile menu) belongs to
 * the account builder and wraps `children` here.
 */
export default async function AccountLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const me = await getMe();
    if (!me) redirect({ href: "/login?next=%2Faccount", locale });
    return <>{children}</>;
}

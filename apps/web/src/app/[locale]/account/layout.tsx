import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";

import { AccountNav } from "#/components/account/account-nav";
import { getMe } from "#/lib/data";
import { redirect } from "#/lib/i18n/navigation";

/** Account shell: signed-in only (otherwise → OTP login, coming back here), with the section nav. */
export default async function AccountLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const me = await getMe();
    if (!me) {
        redirect({ href: "/login?next=%2Faccount", locale });
    }
    const t = await getTranslations("account");
    return (
        <div className="grid gap-6 lg:grid-cols-[15rem_1fr] lg:gap-10">
            <aside className="space-y-4">
                <h1 className="hidden text-xl font-extrabold text-foreground lg:block">{t("title")}</h1>
                <AccountNav />
            </aside>
            <div className="min-w-0">{children}</div>
        </div>
    );
}

import { setRequestLocale } from "next-intl/server";

import { getImpersonation, getLastShop, getSession, redirectToLogin, requireAccountMe } from "#/lib/auth";
import { redirect } from "#/lib/i18n/navigation";
import { accountRoutes, routes } from "#/lib/routes";
import { resolveLanding } from "#/lib/shop/landing";

/**
 * `/` on the admin host: signed out → sign-in; a console impersonation with no own session → its
 * pinned shop; else {@link resolveLanding} over `GET /staff/me` and the last-used shop cookie.
 */
export default async function RootPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [session, impersonation] = await Promise.all([getSession(), getImpersonation()]);
    if (session === null) {
        if (impersonation !== null) redirect({ href: routes.dashboard.generate(), locale, shop: impersonation.shop });
        return redirectToLogin(locale);
    }
    const [{ me }, lastShop] = await Promise.all([requireAccountMe(locale), getLastShop()]);
    const landing = resolveLanding(me.memberships, lastShop);
    if (landing.kind === "shop") redirect({ href: routes.dashboard.generate(), locale, shop: landing.slug });
    redirect({ href: accountRoutes.shops.generate(), locale, shop: null });
}

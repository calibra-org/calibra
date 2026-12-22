import { setRequestLocale } from "next-intl/server";

import { getLastShop, requireAccountMe } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { pendingInvitations } from "#/lib/invitations/server";
import { tabMetadata } from "#/lib/tab/metadata";
import { ShopsView } from "#/views/shops/shops-view";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("shops");

/** The shop list (`docs/multi-workspace.md` §2.1.1): every shop of the account with its detail, pending invitations, and "Create shop". */
export default async function ShopsPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    const { session, me } = await requireAccountMe(locale);
    const [invitations, lastShop] = await Promise.all([pendingInvitations(session.token, locale), getLastShop()]);
    return (
        <ClientMessages namespaces={["Shops", "Roles", "EmptyState"]}>
            <ShopsView
                memberships={me.memberships}
                invitations={invitations.items}
                emailUnverified={invitations.emailUnverified}
                meter={me.shops}
                lastShop={lastShop}
            />
        </ClientMessages>
    );
}

import { setRequestLocale } from "next-intl/server";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { TeamSettings } from "#/views/settings/team/team-settings";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export const generateMetadata = tabMetadata("team");

/** Settings → Team: members, roles and invitations (`team.manage`, admin and up; others get the shop's 404). */
export default async function TeamSettingsPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "team.manage");
    return (
        <ClientMessages namespaces={["Team", "Roles", "Profile", "Reauth"]}>
            <TeamSettings />
        </ClientMessages>
    );
}

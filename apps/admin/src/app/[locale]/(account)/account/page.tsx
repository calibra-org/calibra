import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { ProfileView } from "#/views/profile/profile-view";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("account");

export default async function ProfilePage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Profile", "Settings", "RecordPage"]}>
            <ProfileView />
        </ClientMessages>
    );
}

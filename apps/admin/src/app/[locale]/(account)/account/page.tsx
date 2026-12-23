import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { ProfileView } from "#/views/profile/profile-view";

interface PageProps {
    params: Promise<{ locale: string }>;
    /** `?add=email` opens the email form (the setup guide's last step). */
    searchParams: Promise<{ add?: string | string[] }>;
}

export const generateMetadata = tabMetadata("account");

export default async function ProfilePage({ params, searchParams }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    const addEmail = (await searchParams).add === "email";
    return (
        <ClientMessages namespaces={["Profile", "Reauth", "Settings", "RecordPage"]}>
            <ProfileView addEmail={addEmail} />
        </ClientMessages>
    );
}

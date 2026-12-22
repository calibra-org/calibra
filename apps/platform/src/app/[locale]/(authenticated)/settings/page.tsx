import { setRequestLocale } from "next-intl/server";

import { SignupSettingsSection } from "#/components/SignupSettingsSection";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { SettingsView } from "#/views/settings";

export const generateMetadata = tabMetadata("settings");

export default async function SettingsPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Signup"]}>
            <SettingsView after={<SignupSettingsSection />} />
        </ClientMessages>
    );
}

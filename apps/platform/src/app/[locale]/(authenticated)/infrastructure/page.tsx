import { setRequestLocale } from "next-intl/server";

import { EnglishOnly } from "#/lib/i18n/english-only";
import { InfrastructureView } from "#/views/infrastructure";

/** English-only, whatever the console's locale (`apps/platform/AGENTS.md` → "Ops pages are English-only"). */
export default async function InfrastructurePage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <EnglishOnly namespaces={["Infra", "Monitoring", "Speed"]}>
            <InfrastructureView />
        </EnglishOnly>
    );
}

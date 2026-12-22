import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";

import { EnglishOnly } from "#/lib/i18n/english-only";
import { InfrastructureView } from "#/views/infrastructure";

/** The tab is English too, like the page under it. */
export const metadata: Metadata = { title: { absolute: "Infrastructure · Console" } };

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

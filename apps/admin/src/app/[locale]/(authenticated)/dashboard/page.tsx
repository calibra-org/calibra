import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { cookies } from "next/headers";

import { WELCOME_COOKIE } from "#/lib/cookie-names";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { decodeWelcome } from "#/lib/signup-handoff";
import { DashboardView } from "#/views/dashboard/dashboard-view";
import { SignupWelcomeBanner } from "#/views/dashboard/signup-welcome-banner";

interface PageProps {
    params: Promise<{ locale: string }>;
}

interface DashboardPageProps extends PageProps {
    /** `?welcome=1`: the first view after self-serve signup (the signup handoff redirects here). */
    searchParams: Promise<{ welcome?: string | string[] }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "Dashboard" });
    return { title: t("title") };
}

/**
 * Thin server shell: resolves the locale for next-intl's static optimization and forwards into the
 * client view that owns every widget's React Query subscription. No data is fetched here — by
 * design — so the page header / KPI outlines / chart cards render on first paint regardless of how
 * slow the admin API is. After signup (`?welcome=1`) the welcome banner reads the shop name and
 * masked phone the handoff left in a 10-minute cookie.
 */
export default async function DashboardPage({ params, searchParams }: DashboardPageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    const welcome = (await searchParams).welcome === "1" ? decodeWelcome((await cookies()).get(WELCOME_COOKIE)?.value) : null;
    return (
        <ClientMessages namespaces={["Dashboard"]}>
            {welcome !== null && <SignupWelcomeBanner shop={welcome.shop} phone={welcome.phone} locale={locale} />}
            <DashboardView />
        </ClientMessages>
    );
}

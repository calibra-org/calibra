import { setRequestLocale } from "next-intl/server";
import { cookies } from "next/headers";

import { WELCOME_COOKIE } from "#/lib/cookie-names";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { getSetupGuide } from "#/lib/shop/setup-guide";
import { decodeWelcome } from "#/lib/signup-handoff";
import { tabMetadata } from "#/lib/tab/metadata";
import { DashboardView } from "#/views/dashboard/dashboard-view";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

interface DashboardPageProps extends PageProps {
    /** `?welcome=1`: the first view after self-serve signup (the signup handoff redirects here). */
    searchParams: Promise<{ welcome?: string | string[] }>;
}

export const generateMetadata = tabMetadata("dashboard");

/**
 * Thin server shell: resolves the locale for next-intl's static optimization and forwards into the
 * client view that owns every widget's React Query subscription. The one read made here is the setup
 * guide, a single light row that decides whether a card stands above everything else, so a new shop's
 * first paint is already the right one. After signup (`?welcome=1`) the guide also says whose number
 * signed in, from the 10-minute cookie the handoff left.
 */
export default async function DashboardPage({ params, searchParams }: DashboardPageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    const welcome = (await searchParams).welcome === "1" ? decodeWelcome((await cookies()).get(WELCOME_COOKIE)?.value) : null;
    const guide = await getSetupGuide(shop);
    return (
        <ClientMessages namespaces={["Dashboard", "SetupGuide"]}>
            <DashboardView guide={guide} welcome={welcome} />
        </ClientMessages>
    );
}

import type { Locale } from "@raayti/shared/i18n";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { AuthBrand } from "#/components/AuthBrand";
import { ThemeToggle } from "#/components/ThemeToggle";
import { fetchStaffMe, requireAccount } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { cn } from "#/lib/utils";
import { CONSENT_REQUEST_RE, type ConsentState, consentErrorKind } from "#/views/ai/consent/consent-model";
import { loadConsentRequest } from "#/views/ai/consent/consent-request.server";
import { ConsentView } from "#/views/ai/consent/consent-view";

interface PageProps {
    params: Promise<{ locale: string }>;
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "ai.consent" });
    return { title: t("title"), referrer: "no-referrer", robots: { index: false, follow: false } };
}

function single(value: string | string[] | undefined): string | null {
    return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * The AI consent page (`docs/mcp.md` §2.4): `/oauth/authorize` sends the browser here with
 * `?request=mar_…`, or with `?error=…` when the app itself failed its checks. An error page needs no
 * sign-in; a request does, and the sign-in comes back here through `next`. The request is read on
 * the server with the person's own session; only allow and deny run in the browser. `proxy.ts`
 * sends this route `frame-ancestors 'none'` and `Referrer-Policy: no-referrer`.
 */
export default async function OAuthConsentPage({ params, searchParams }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    const query = await searchParams;
    const error = single(query.error);
    const requestId = single(query.request);

    let state: ConsentState;
    let account: { email: string | null; hasPhone: boolean } | null = null;
    if (error !== null) {
        state = { kind: "error", error: consentErrorKind(error) };
    } else if (requestId === null || !CONSENT_REQUEST_RE.test(requestId)) {
        state = { kind: "notFound" };
    } else {
        const session = await requireAccount(locale);
        const [loaded, me] = await Promise.all([
            loadConsentRequest(session.token, requestId, locale),
            fetchStaffMe(session.token, locale),
        ]);
        state = loaded;
        account = { email: me?.account.email ?? session.email ?? null, hasPhone: me?.account.phone_verified === true };
    }

    return (
        <ClientMessages namespaces={["ai.consent", "ai.common", "Roles", "Reauth", "Theme"]}>
            <main className="relative grid min-h-dvh place-items-center bg-background px-4 py-12">
                <div className="absolute end-4 top-4 z-10">
                    <ThemeToggle />
                </div>
                <div className={cn("flex w-full flex-col items-stretch gap-8", state.kind === "live" ? "max-w-lg" : "max-w-md")}>
                    <AuthBrand />
                    <ConsentView state={state} locale={locale as Locale} account={account} />
                </div>
            </main>
        </ClientMessages>
    );
}

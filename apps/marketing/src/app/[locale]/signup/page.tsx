import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";

import { Container } from "#/components/layout/container";
import { BuildingShot } from "#/components/signup/building-shot";
import { SignupFlow } from "#/components/signup/signup-flow";
import { signupStrings } from "#/components/signup/signup-strings";
import { anchors } from "#/lib/anchors";
import { type MarketingLocale, routing } from "#/lib/i18n/routing";
import {
    SIGNUP_FLASH_COOKIE,
    adminOriginFor,
    adminShopUrlFor,
    decodeFlash,
    decodeFlow,
    initialView,
    readErrorSearch,
    readSignupRef,
    readUtm,
    signupCookieName,
} from "#/lib/signup/flow";
import { signupOpen, siteUrl } from "#/lib/site";

/** A form step, not a landing (PLAN P9.5): never indexed. */
export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations({ locale: routing.defaultLocale, namespace: "signup" });
    return { title: t("metaTitle"), robots: { index: false, follow: false } };
}

interface SignupPageProps {
    params: Promise<{ locale: MarketingLocale }>;
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** The first value of a query key. */
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/**
 * A blocking route, like `/start`: the no-JS flow picks its step from the signup cookie, which only
 * a request-time render can read, and a streamed `<Suspense>` hole would need a script to appear.
 */
export const instant = false;

/**
 * `/signup` (PLAN P9): phone → code → (the phone's shops) → shop name and address → building →
 * the new shop's admin, signed in. Only while `NEXT_PUBLIC_SIGNUP_OPEN=true`; otherwise it is a 404
 * and every «شروع رایگان» keeps opening the lead form. With signup open but the API's
 * `SIGNUP_MODE` closed, every submit answers `E_SIGNUP_PAUSED` and the page sends the visitor to
 * the lead form instead.
 *
 * The step comes from the httpOnly signup cookie the server action writes; a refused no-JS submit
 * adds `?e=` (and the typed values in a one-minute flash cookie). `?ref=` and `utm_*` are carried
 * into the flow when the code is first sent.
 */
export default async function SignupPage({ params, searchParams }: SignupPageProps) {
    if (!signupOpen) notFound();
    const { locale } = await params;
    setRequestLocale(locale);
    const query = await searchParams;
    const get = (name: string) => first(query[name]);
    const jar = await cookies();
    const error = readErrorSearch(get);
    const template = process.env.ADMIN_URL_TEMPLATE;
    const adminOrigin = adminOriginFor(template, siteUrl.host);
    const view = initialView({
        flow: decodeFlow(jar.get(signupCookieName(siteUrl.protocol === "https:"))?.value, (slug) =>
            adminShopUrlFor(slug, template, siteUrl.host),
        ),
        error,
        flash: decodeFlash(jar.get(SIGNUP_FLASH_COOKIE)?.value),
        readySlug: get("s"),
        adminOrigin,
    });

    return (
        <main
            id={anchors.main}
            className="min-h-[70dvh] pt-[calc(var(--mk-header-h)+96px)] pb-32 max-lg:pt-[calc(var(--mk-header-h)+72px)] max-lg:pb-24 max-md:pt-[calc(var(--mk-header-h)+40px)] max-md:pb-16"
        >
            <Container>
                <SignupFlow
                    strings={await signupStrings()}
                    initial={{ view, error }}
                    from={readSignupRef(get("ref"))}
                    utm={readUtm(get)}
                    shopHost={siteUrl.host}
                    adminOrigin={adminOrigin}
                    building={<BuildingShot />}
                />
            </Container>
        </main>
    );
}

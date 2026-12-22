import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";

import { LogoSlot } from "#/components/brand/logo-slot";
import { SignupFlow } from "#/components/signup/signup-flow";
import { signupStrings } from "#/components/signup/signup-strings";
import { previewKinds } from "#/content/shop-kinds";
import { anchors } from "#/lib/anchors";
import { type MarketingLocale, routing } from "#/lib/i18n/routing";
import { routes } from "#/lib/routes";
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
import { previewStrings } from "#/mocks/signup-preview/preview-strings";
import "#/components/cta/switch.css";
import "#/components/signup/signup.css";
import "#/mocks/signup-preview/signup-preview.css";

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
 * `/signup` (PLAN P9): phone → code → (the phone's shops) → what it sells → name and address →
 * building → the new shop's dashboard, signed in. Only while `NEXT_PUBLIC_SIGNUP_OPEN=true`; otherwise it is a 404
 * and every «شروع رایگان» keeps opening the lead form. With signup open but the API's
 * `SIGNUP_MODE` closed, every submit answers `E_SIGNUP_PAUSED` and the page says so.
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

    // oxlint-disable-next-line raayti/no-render-clock -- a request-time render (`instant = false`, after `cookies()`), never prerendered
    const now = Date.now();

    return (
        <main id={anchors.main}>
            <SignupFlow
                strings={await signupStrings()}
                initial={{ view, error, now }}
                from={readSignupRef(get("ref"))}
                utm={readUtm(get)}
                shopHost={siteUrl.host}
                adminOrigin={adminOrigin}
                kinds={previewKinds()}
                preview={previewStrings()}
                logo={
                    <a href={routes.home.generate()} className="-mx-1.5 rounded-md px-1.5 py-1 mk-focus-ring">
                        <LogoSlot />
                    </a>
                }
            />
        </main>
    );
}

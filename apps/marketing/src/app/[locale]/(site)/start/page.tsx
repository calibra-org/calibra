import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { cookies } from "next/headers";

import { SubPage } from "#/components/layout/sub-page";
import { LeadForm } from "#/components/lead/lead-form";
import { LEAD_FLASH_COOKIE, type LeadState, decodeLeadFlash, readLeadStatus } from "#/components/lead/lead-state";
import { leadStrings } from "#/components/lead/lead-strings";
import { TextLink } from "#/components/link/text-link";
import { anchors } from "#/lib/anchors";
import { type MarketingLocale, routing } from "#/lib/i18n/routing";
import { readMaskedPhone } from "#/lib/phone";
import { routes } from "#/lib/routes";

/** A result page, not content: never indexed, its links still followed. */
export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations({ locale: routing.defaultLocale, namespace: "start" });
    return { title: t("metaTitle"), robots: { index: false, follow: true } };
}

interface StartPageProps {
    params: Promise<{ locale: MarketingLocale }>;
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** The first value of a query key. */
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/**
 * A blocking route: the whole page renders per request, with no static shell and no `<Suspense>`
 * hole. The point of `/start` is the visitor without JavaScript, and a streamed hole is swapped in
 * by a script: without one the browser would keep showing the fallback. Navigation validation is
 * off for it (`instant = false`); the page is small and nothing links to it with prefetching.
 */
export const instant = false;

/**
 * `/start` (PLAN P5.9): where the lead form lands without JavaScript. The server action answers a
 * native submit with a 303 here (`?s=ok&m=…`, `?s=invalid`, `?s=down`), so a refresh never posts
 * again; `/` is prerendered and cannot read a query itself. It shows the same form in the matching
 * state: the success panel with the masked number, or the form with its error line, ready to try
 * again, the typed number and shop name put back from the action's one-minute flash cookie. Opened
 * plainly it is just the form. `m` is the API's masked receipt, accepted only in its
 * exact shape (`readMaskedPhone`), so the page never echoes arbitrary text from its address.
 */
export default async function StartPage({ params, searchParams }: StartPageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    const t = await getTranslations("start");
    const lead = await getTranslations("lead");
    const strings = await leadStrings();
    const query = await searchParams;
    const status = readLeadStatus(first(query.s));
    const state: LeadState | undefined = status
        ? { status, masked: status === "ok" ? (readMaskedPhone(first(query.m)) ?? undefined) : undefined }
        : undefined;
    /** A failed submit's values, from the action's flash cookie, so the number comes back to be fixed. */
    const values =
        status === "invalid" || status === "down" ? decodeLeadFlash((await cookies()).get(LEAD_FLASH_COOKIE)?.value) : undefined;

    return (
        <SubPage title={lead("title")} lead={lead("intro")}>
            <div
                id={anchors.start}
                className="mt-10 scroll-mt-[calc(var(--mk-header-h)+48px)] rounded-xl border border-border bg-card p-8 max-md:mt-8 max-md:p-5"
            >
                <LeadForm strings={strings} from="start" idPrefix="lead-start" initialState={state} initialValues={values} />
            </div>
            <p className="mt-8">
                <TextLink href={routes.home.generate()} className="text-mk-small">
                    {t("home")}
                </TextLink>
            </p>
        </SubPage>
    );
}

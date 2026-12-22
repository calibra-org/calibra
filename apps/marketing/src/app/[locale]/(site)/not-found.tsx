import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { StartLink } from "#/components/cta/start-link";
import { SubPage } from "#/components/layout/sub-page";
import { TextLink } from "#/components/link/text-link";
import { routing } from "#/lib/i18n/routing";
import { routes } from "#/lib/routes";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations({ locale: routing.defaultLocale, namespace: "notFound" });
    return { title: t("metaTitle"), robots: { index: false, follow: true } };
}

/**
 * The 404 (PLAN P5.11), inside the site's layout so the header, footer and the «شروع رایگان» dialog
 * stay: «این صفحه پیدا نشد.», a line that does not blame the visitor, and two ways on, the home page
 * and «شروع رایگان». Unknown paths reach it through the `[...rest]` catch-all; Next adds the 404
 * status and `noindex`, and the metadata says `noindex` too. The R5 still life (PLAN §5) can join it
 * once the owner's art lands.
 */
export default async function NotFound() {
    const t = await getTranslations({ locale: routing.defaultLocale, namespace: "notFound" });
    return (
        <SubPage eyebrow={t("eyebrow")} title={t("title")} lead={t("body")}>
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
                <StartLink from="notFound" />
                <TextLink href={routes.home.generate()} arrow>
                    {t("home")}
                </TextLink>
            </div>
        </SubPage>
    );
}

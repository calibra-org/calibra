import { getTranslations, setRequestLocale } from "next-intl/server";

import { StartLink } from "#/components/cta/start-link";
import { SubPage } from "#/components/layout/sub-page";
import { DraftBanner } from "#/components/legal/draft-banner";
import { legalMetadata } from "#/components/legal/legal-meta";
import { TextLink } from "#/components/link/text-link";
import { legal } from "#/content/legal";
import { supportChannels } from "#/content/support";
import type { MarketingLocale } from "#/lib/i18n/routing";
import { dashboardOrigin } from "#/lib/site";

export const ensureStatic = "navigation";

export const generateMetadata = () => legalMetadata("contact");

/**
 * «تماس» (PLAN P5.11). A shop's way to reach the team is the dashboard's support tickets, so the page
 * leads there; a visitor without a shop gets «شروع رایگان». Once `src/content/support.ts` has real
 * channels (PLAN §6 #8) they are listed here as links, with the legal entity's details to follow (#13).
 */
export default async function ContactPage({ params }: { params: Promise<{ locale: MarketingLocale }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const t = await getTranslations("legal.contact");
    const labels = await getTranslations("support");
    const channels = supportChannels();
    return (
        <SubPage banner={legal.contact === "draft" ? <DraftBanner /> : null} title={t("title")} lead={t("lead")}>
            {channels.length > 0 ? (
                <ul className="mt-8 flex flex-col gap-3">
                    {channels.map((channel) => (
                        <li key={channel.key} className="text-mk-body text-muted-foreground">
                            {labels(channel.key)}:{" "}
                            <a href={channel.href} className="text-foreground underline underline-offset-4">
                                <bdi dir="ltr">{channel.display}</bdi>
                            </a>
                        </li>
                    ))}
                </ul>
            ) : (
                <p className="mt-6 text-mk-body text-muted-foreground">{t("body")}</p>
            )}
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
                <StartLink from="contact" />
                <TextLink href={`${dashboardOrigin}/`} arrow>
                    {t("login")}
                </TextLink>
            </div>
        </SubPage>
    );
}

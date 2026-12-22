import { getTranslations, setRequestLocale } from "next-intl/server";

import { StartLink } from "#/components/cta/start-link";
import { SubPage } from "#/components/layout/sub-page";
import { DraftBanner } from "#/components/legal/draft-banner";
import { legalMetadata } from "#/components/legal/legal-meta";
import { legal } from "#/content/legal";
import { supportChannels } from "#/content/support";
import type { MarketingLocale } from "#/lib/i18n/routing";

export const ensureStatic = "navigation";

export const generateMetadata = () => legalMetadata("contact");

/**
 * «تماس» (PLAN P5.11). Until the owner publishes real channels (PLAN §6 #8) the one way in is the
 * lead form, so the page says so and offers «شروع رایگان»; once `src/content/support.ts` has them,
 * they are listed here as real links, with the legal entity's details to follow (#13).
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
            <div className="mt-8">
                <StartLink from="contact" />
            </div>
        </SubPage>
    );
}

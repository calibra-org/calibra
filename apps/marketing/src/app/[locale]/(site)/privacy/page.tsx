import { getTranslations, setRequestLocale } from "next-intl/server";

import { SubPage } from "#/components/layout/sub-page";
import { DraftBanner } from "#/components/legal/draft-banner";
import { legalMetadata } from "#/components/legal/legal-meta";
import { legal } from "#/content/legal";
import { richTags } from "#/lib/i18n/rich";
import type { MarketingLocale } from "#/lib/i18n/routing";

export const ensureStatic = "navigation";

export const generateMetadata = () => legalMetadata("privacy");

/** The draft's sections, keys of `legal.privacy`, each a title and a paragraph. */
const SECTIONS = ["form", "abuse", "cookies"] as const;

/**
 * «حریم خصوصی» (PLAN P5.11), the page the lead form's consent line links to. A draft until the
 * owner's lawyer reviews it (PLAN §6 #13), and limited to what the system does today, each point
 * listed with its evidence in `docs/claims.md`: what the form stores, that the IP and user agent are
 * kept only as a one-way hash, and that the site sets no cookie and loads nothing from elsewhere.
 */
export default async function PrivacyPage({ params }: { params: Promise<{ locale: MarketingLocale }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const t = await getTranslations("legal.privacy");
    return (
        <SubPage banner={legal.privacy === "draft" ? <DraftBanner /> : null} title={t("title")} lead={t("lead")}>
            {SECTIONS.map((section) => (
                <section key={section} aria-labelledby={`privacy-${section}`} className="mt-10">
                    <h2 id={`privacy-${section}`} className="text-mk-title text-foreground-heading">
                        {t(`${section}Title`)}
                    </h2>
                    <p className="mt-2 text-mk-body text-muted-foreground">{t.rich(`${section}Body`, richTags)}</p>
                </section>
            ))}
        </SubPage>
    );
}

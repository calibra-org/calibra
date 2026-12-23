import { getTranslations, setRequestLocale } from "next-intl/server";

import { SubPage } from "#/components/layout/sub-page";
import { DraftBanner } from "#/components/legal/draft-banner";
import { legalMetadata } from "#/components/legal/legal-meta";
import { legal } from "#/content/legal";
import type { MarketingLocale } from "#/lib/i18n/routing";

export const ensureStatic = "navigation";

export const generateMetadata = () => legalMetadata("terms");

/** The draft's sections, keys of `legal.terms`, each a title and a paragraph. */
const SECTIONS = ["trial", "data"] as const;

/**
 * «قوانین و مقررات» (PLAN P5.11), what the sign-up's button accepts (`termsVersion` in
 * `#/content/legal`). A draft until the owner's lawyer supplies the text (PLAN §6 #13), so it holds
 * only what the product already does, each point listed with its evidence in `docs/claims.md`.
 */
export default async function TermsPage({ params }: { params: Promise<{ locale: MarketingLocale }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const t = await getTranslations("legal.terms");
    return (
        <SubPage banner={legal.terms === "draft" ? <DraftBanner /> : null} title={t("title")} lead={t("lead")}>
            {SECTIONS.map((section) => (
                <section key={section} aria-labelledby={`terms-${section}`} className="mt-10">
                    <h2 id={`terms-${section}`} className="text-mk-title text-foreground-heading">
                        {t(`${section}Title`)}
                    </h2>
                    <p className="mt-2 text-mk-body text-muted-foreground">{t(`${section}Body`)}</p>
                </section>
            ))}
        </SubPage>
    );
}

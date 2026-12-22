import { getTranslations, setRequestLocale } from "next-intl/server";

import { SubPage } from "#/components/layout/sub-page";
import { DraftBanner } from "#/components/legal/draft-banner";
import { legalMetadata } from "#/components/legal/legal-meta";
import { legal } from "#/content/legal";
import type { MarketingLocale } from "#/lib/i18n/routing";

export const ensureStatic = "navigation";

export const generateMetadata = () => legalMetadata("terms");

/**
 * «قوانین و مقررات» (PLAN P5.11): a stub until the owner's lawyer supplies the text (PLAN §6 #13).
 * It says only what is true today: the terms are published before self-serve signup opens, and a
 * number left in the lead form is used to arrange the shop's setup.
 */
export default async function TermsPage({ params }: { params: Promise<{ locale: MarketingLocale }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const t = await getTranslations("legal.terms");
    return (
        <SubPage banner={legal.terms === "draft" ? <DraftBanner /> : null} title={t("title")} lead={t("lead")}>
            <p className="mt-6 text-mk-body text-muted-foreground">{t("body")}</p>
        </SubPage>
    );
}

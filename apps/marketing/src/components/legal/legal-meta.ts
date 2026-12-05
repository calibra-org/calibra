import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { legal, type LegalPage } from "#/content/legal";
import { routing } from "#/lib/i18n/routing";

/**
 * A legal page's metadata: its title, and `noindex` while the page is a draft (PLAN P5.11), so no
 * unreviewed legal text reaches a search index. Its links stay followed.
 */
export async function legalMetadata(page: LegalPage): Promise<Metadata> {
    const t = await getTranslations({ locale: routing.defaultLocale, namespace: `legal.${page}` });
    return {
        title: t("metaTitle"),
        robots: legal[page] === "draft" ? { index: false, follow: true } : undefined,
    };
}

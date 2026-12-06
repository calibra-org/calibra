import { setRequestLocale } from "next-intl/server";

import { redirect } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

/**
 * The retired Banners tab: banners are edited on their section in the storefront Composer now, so
 * old links and bookmarks land on Shop design (which opens it).
 */
export default async function BannersPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    redirect({ href: routes.design.generate(), locale, shop });
}

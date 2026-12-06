import { setRequestLocale } from "next-intl/server";

import { redirect } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

/**
 * The retired Branding tab: the shop's look (name, tagline, logo, favicon, colour, corners, fonts)
 * is edited in the storefront Composer's theme panel now, so old links and bookmarks land on Shop
 * design (which opens it).
 */
export default async function BrandingPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    redirect({ href: routes.design.generate(), locale, shop });
}

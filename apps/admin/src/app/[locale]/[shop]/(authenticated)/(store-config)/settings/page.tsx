import { setRequestLocale } from "next-intl/server";

import { redirect } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

export default async function SettingsIndex({ params }: { params: Promise<{ locale: string; shop: string }> }) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    redirect({ href: routes.settings.group.generate({ group: "general" }), locale, shop });
}

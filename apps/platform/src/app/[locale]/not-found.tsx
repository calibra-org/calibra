import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { RaaytiLogo } from "#/components/RaaytiLogo";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("Tab.page");
    return { title: t("notFound") };
}

export default async function NotFound() {
    const t = await getTranslations("NotFound");
    return (
        <main className="grid min-h-dvh place-items-center bg-inset px-4 text-center">
            <div className="flex flex-col items-center gap-3">
                <RaaytiLogo className="mb-4" />
                <span className="font-semibold text-4xl">404</span>
                <p className="text-muted-foreground text-sm">{t("message")}</p>
                <Link href={routes.overview.generate()} className="text-link text-sm underline-offset-4 hover:underline">
                    {t("home")}
                </Link>
            </div>
        </main>
    );
}

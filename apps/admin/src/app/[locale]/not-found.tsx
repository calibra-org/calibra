import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { getLocale } from "next-intl/server";

import { RaaytiLogo } from "#/components/RaaytiLogo";
import { AccountLink } from "#/lib/i18n/navigation";
import { accountRoutes } from "#/lib/routes";
import { tabMetadataFor } from "#/lib/tab/metadata";

export async function generateMetadata(): Promise<Metadata> {
    return tabMetadataFor(await getLocale(), "notFound");
}

/** Locale-level 404 (a malformed shop slug, an unknown account page) — centred so it reads the same under RTL and LTR. */
export default function NotFound() {
    const t = useTranslations("NotFound");
    return (
        <main className="grid min-h-dvh place-items-center px-6">
            <section className="flex max-w-md flex-col items-center gap-4 text-center">
                <RaaytiLogo className="mb-4" />
                <p className="font-bold text-5xl text-muted-foreground tracking-tight">{t("code")}</p>
                <h1 className="font-semibold text-xl">{t("title")}</h1>
                <p className="text-muted-foreground">{t("description")}</p>
                <AccountLink
                    href={accountRoutes.root.generate()}
                    className="rounded-md border border-border px-4 py-2 text-sm transition hover:bg-accent"
                >
                    {t("back")}
                </AccountLink>
            </section>
        </main>
    );
}

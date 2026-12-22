import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { getLocale } from "next-intl/server";

import { AccountLink } from "#/lib/i18n/navigation";
import { accountRoutes } from "#/lib/routes";
import { tabMetadataFor } from "#/lib/tab/metadata";

export async function generateMetadata(): Promise<Metadata> {
    return tabMetadataFor(await getLocale(), "shopNotFound");
}

/**
 * The one answer for a shop path the person cannot open (`docs/multi-workspace.md` §2.5): an
 * unknown shop and a shop they are not a member of read the same, because the API answers both with
 * the same bytes and the copy must not tell them apart.
 */
export default function ShopNotFound() {
    const t = useTranslations("ShopNotFound");
    return (
        <main className="grid min-h-dvh place-items-center px-6">
            <section className="flex max-w-md flex-col items-center gap-4 text-center">
                <p className="font-bold text-5xl text-muted-foreground tracking-tight">404</p>
                <h1 className="font-semibold text-heading">{t("title")}</h1>
                <p className="text-body text-muted-foreground">{t("description")}</p>
                <AccountLink
                    href={accountRoutes.shops.generate()}
                    className="rounded-md border border-border px-4 py-2 text-ui transition hover:bg-accent"
                >
                    {t("allShops")}
                </AccountLink>
            </section>
        </main>
    );
}

import { getTranslations } from "next-intl/server";

import { Clock, ShieldAlert, Store } from "#/icons";
import type { UnavailableReason } from "#/lib/auth";
import { AccountLink } from "#/lib/i18n/navigation";
import { accountRoutes } from "#/lib/routes";

const ICONS = { suspended: ShieldAlert, archived: Store, maintenance: Clock } as const;

/**
 * What a member sees on a shop the API answers `503 E_TENANT_UNAVAILABLE` for
 * (`docs/multi-workspace.md` §2.5): suspended by the platform, closed by its owner, or briefly in
 * maintenance. It names only the shop path the person typed and leads back to the shop list; the
 * API answered before auth, so nothing about the shop's data is shown.
 */
export async function ShopUnavailable({ reason, locale }: { reason: UnavailableReason; locale: string }) {
    const t = await getTranslations({ locale, namespace: "ShopUnavailable" });
    const Icon = ICONS[reason];
    return (
        <main className="grid min-h-dvh place-items-center bg-background px-6">
            <section className="flex max-w-md flex-col items-center gap-4 text-center">
                <div className="grid size-12 place-items-center rounded-full bg-muted text-muted-foreground">
                    <Icon className="size-6" aria-hidden="true" />
                </div>
                <h1 className="font-semibold text-heading">{t(`${reason}.title`)}</h1>
                <p className="text-body text-muted-foreground">{t(`${reason}.description`)}</p>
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

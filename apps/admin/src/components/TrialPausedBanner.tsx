import { getTranslations } from "next-intl/server";

import { TriangleAlert } from "#/icons";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

/**
 * The persistent banner while the trial job has closed the storefront (`paused_reason =
 * trial_expired`). Rendered by the authenticated layout on every page, full width above the chrome
 * like the impersonation banner, until a recorded payment reopens the shop. The admin itself stays
 * open: maintenance only closes the storefront to customers. The pay link shows only to a member
 * who can pay (`billing.manage`, owners); everyone else reads the notice.
 */
export async function TrialPausedBanner({ canPay }: { canPay: boolean }) {
    const t = await getTranslations("Subscription.banner");
    return (
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-warning-solid px-4 py-2 text-sm text-warning-foreground">
            <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
            <span className="font-medium">{t("trialExpired")}</span>
            {canPay && (
                <Link
                    href={routes.subscription.generate()}
                    className="inline-flex items-center rounded-md border border-warning-foreground px-2.5 py-1 font-medium text-warning-foreground transition-colors hover:bg-warning-solid-hover pointer-coarse:min-h-11 pointer-coarse:px-3.5"
                >
                    {t("pay")}
                </Link>
            )}
        </div>
    );
}

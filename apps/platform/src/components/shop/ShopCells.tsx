"use client";

import { useLocale, useTranslations } from "next-intl";

import { Code } from "#/components/Code";
import { Money } from "#/components/Money";
import { StatusPill, tenantStatusTone } from "#/components/StatusPill";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import { Wrench } from "#/icons";
import { billingTodayIso, calendarDaysBetween, formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import type { TenantListItem } from "#/lib/types";

/**
 * Cell renderers shared by every shops table (overview + shops list) so a shop reads identically
 * wherever it appears: name over an LTR slug chip, the lifecycle pill (+ maintenance wrench), and
 * the exact balance with its overdue age.
 */

export function ShopNameCell({ id, name, slug }: { id: number; name: string; slug: string }) {
    return (
        <div className="flex min-w-0 flex-col items-start gap-1">
            <Link href={routes.tenants.detail.generate({ id: id })} className="max-w-full truncate font-medium hover:underline">
                {name}
            </Link>
            <Code className="text-[11px]">{slug}</Code>
        </div>
    );
}

export function ShopStatusCell({
    status,
    maintenance,
    maintenanceMessage,
}: {
    status: string;
    maintenance?: boolean;
    maintenanceMessage?: string | null;
}) {
    const t = useTranslations("Tenants");
    const tl = useTranslations("Lifecycle");
    return (
        <span className="inline-flex items-center gap-1.5">
            <StatusPill tone={tenantStatusTone(status)}>{t(`status${cap(status)}` as "statusActive")}</StatusPill>
            {maintenance ? (
                <Tooltip>
                    <TooltipTrigger render={<span className="inline-flex text-warning" />}>
                        <Wrench className="size-3.5" aria-label={tl("maintenancePill")} />
                    </TooltipTrigger>
                    <TooltipContent>{maintenanceMessage || tl("maintenancePill")}</TooltipContent>
                </Tooltip>
            ) : null}
        </span>
    );
}

export function BalanceCell({ billing }: { billing: TenantListItem["billing"] }) {
    const t = useTranslations("Tenants");
    const locale = useLocale();
    if (billing.balance_due <= 0) return <span className="text-faint">—</span>;
    return (
        <div className="flex flex-col items-end gap-0.5">
            <Money value={billing.balance_due} className={billing.overdue_since ? "text-danger" : undefined} />
            {billing.overdue_since ? (
                <span className="text-danger text-xs">
                    {t("overdueDays", {
                        n: formatNumber(calendarDaysBetween(billing.overdue_since, billingTodayIso()), locale),
                    })}
                </span>
            ) : null}
        </div>
    );
}

export function cap(s: string): string {
    return s.charAt(0).toUpperCase() + s.slice(1);
}

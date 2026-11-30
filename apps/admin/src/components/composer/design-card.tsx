"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Palette } from "#/icons";
import { formatNumber } from "#/lib/format";
import { useComposerStatus } from "#/lib/queries/composer";

import { useCanDesign } from "./access";
import { CustomizeShopForm } from "./customize-shop";

/**
 * The dashboard's "Shop look" card: what is live (published version or the default layout, and
 * whether a draft is waiting) and the "Customize shop" button. Shown only to admins who may design
 * the shop and only for a template the Composer supports.
 */
export function DesignCard() {
    const t = useTranslations("Composer");
    const locale = useLocale() as Locale;
    const canDesign = useCanDesign();
    const status = useComposerStatus();
    if (!canDesign || status.data?.composable === false) return null;
    const published = status.data?.published ?? null;

    return (
        <div
            className="flex flex-col gap-4 rounded-xl border border-border bg-card px-5 py-4 text-card-foreground shadow-xs sm:flex-row sm:items-center"
            data-testid="dashboard-design-card"
        >
            <div className="flex min-w-0 flex-1 items-start gap-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                    <Palette className="size-5" aria-hidden="true" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-2 font-semibold">
                        {t("dashboard.title")}
                        {status.data ? (
                            <Badge variant="secondary" tone={published ? "success" : "info"}>
                                {published
                                    ? t("dashboard.live", { number: formatNumber(published.number, locale) })
                                    : t("dashboard.default")}
                            </Badge>
                        ) : null}
                        {status.data?.has_unpublished_changes ? (
                            <Badge variant="secondary" tone="warning">
                                {t("dashboard.unpublished")}
                            </Badge>
                        ) : null}
                    </span>
                    <span className="text-muted-foreground text-sm">{t("dashboard.body")}</span>
                </div>
            </div>
            <CustomizeShopForm className="max-sm:[&>button]:w-full">
                <Button type="submit" data-testid="dashboard-customize-shop">
                    <Palette className="size-4" aria-hidden="true" />
                    {t("customize")}
                </Button>
            </CustomizeShopForm>
        </div>
    );
}

"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Palette } from "#/icons";
import { formatNumber } from "#/lib/format";
import { useComposerStatus } from "#/lib/queries/composer";

import { CustomizeShopForm } from "./customize-shop";

/**
 * The dashboard's "Shop look" card: what is live (published version or the default layout, and
 * whether a draft is waiting) and a "Customize shop" link. Shown only for a template the
 * Composer supports.
 */
export function DesignCard() {
    const t = useTranslations("Composer");
    const locale = useLocale() as Locale;
    const status = useComposerStatus();
    if (status.data?.composable === false) return null;
    const published = status.data?.published ?? null;

    return (
        <div
            className="flex flex-col gap-3 rounded-lg border border-border bg-card shadow-xs px-4 py-3 text-card-foreground sm:flex-row sm:items-center"
            data-testid="dashboard-design-card"
        >
            <div className="flex min-w-0 flex-1 items-start gap-3">
                <Palette className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-2 font-semibold text-body">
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
                    <span className="text-muted-foreground text-ui">{t("dashboard.body")}</span>
                </div>
            </div>
            {/** The top bar already carries "Customize shop", so the card's copy is a quiet link, not a second button (spec §8.A). */}
            <CustomizeShopForm>
                <Button type="submit" variant="link" size="sm" data-testid="dashboard-customize-shop">
                    {t("customize")}
                </Button>
            </CustomizeShopForm>
        </div>
    );
}

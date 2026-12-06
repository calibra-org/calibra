"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { Badge } from "#/components/ui/badge";
import { Button, buttonVariants } from "#/components/ui/button";
import { Skeleton } from "#/components/ui/skeleton";
import { ArrowEnd, Eye, Palette } from "#/icons";
import { formatNumber, formatRelativeTime } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useComposerStatus } from "#/lib/queries/composer";
import { routes } from "#/lib/routes";
import { useCan } from "#/lib/shop/shop-context";
import { storefrontHomeUrl } from "#/lib/shop/shop-info";
import { useShopInfo } from "#/lib/shop/shop-info-context";
import { cn } from "#/lib/utils";

import { CustomizeShopForm } from "./customize-shop";

/**
 * The dashboard's "Shop look" card (prototype «ظاهر فروشگاه»): what is live (the published version
 * or the default layout), whether a draft is waiting and when it was last edited, then the actions —
 * Preview opens the live shop, Publish changes opens the Composer (where publishing happens, so it
 * shows only while a draft is waiting) and Edit design goes to Online store → Shop design. All
 * quiet: the page's one primary is in its header. Shown only for a template the Composer supports,
 * and only to a role holding `design.manage` (every action on it leads to a page staff cannot open).
 */
export function DesignCard() {
    return useCan("design.manage") ? <DesignCardBody /> : null;
}

function DesignCardBody() {
    const t = useTranslations("Composer");
    const locale = useLocale() as Locale;
    const status = useComposerStatus();
    const shop = useShopInfo();
    if (status.data?.composable === false) return null;
    const published = status.data?.published ?? null;
    const previewUrl = storefrontHomeUrl(shop?.storefrontUrl);
    const lastEdit = status.data?.draft_updated_at ?? null;

    return (
        <section
            aria-label={t("dashboard.title")}
            className="flex flex-col gap-3 rounded-lg border border-border bg-card px-4 py-4 text-card-foreground sm:flex-row sm:items-center sm:gap-3.5 sm:px-5"
            data-testid="dashboard-design-card"
        >
            <div className="flex min-w-0 flex-1 items-center gap-3.5">
                <span className="grid size-7 shrink-0 place-items-center rounded-md bg-inset">
                    <Palette className="size-4 text-faint" aria-hidden="true" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-body text-foreground-heading">{t("dashboard.title")}</span>
                        {status.data === undefined ? (
                            <Skeleton className="h-5 w-32 rounded-full" />
                        ) : (
                            <Badge variant="secondary" tone={published ? "success" : "info"}>
                                {published
                                    ? t("dashboard.live", { number: formatNumber(published.number, locale) })
                                    : t("dashboard.default")}
                            </Badge>
                        )}
                        {status.data?.has_unpublished_changes ? (
                            <Badge variant="secondary" tone="warning">
                                {t("dashboard.unpublished")}
                            </Badge>
                        ) : null}
                    </span>
                    <span className="text-muted-foreground text-ui">
                        {t("dashboard.body")}
                        {lastEdit !== null ? ` ${t("dashboard.lastEdit", { when: formatRelativeTime(lastEdit, locale) })}` : null}
                    </span>
                </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2 sm:ms-auto">
                {previewUrl !== null ? (
                    <a
                        href={previewUrl}
                        target="_blank"
                        rel="noopener"
                        className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "text-muted-foreground")}
                        data-testid="dashboard-design-preview"
                    >
                        <Eye className="size-4" aria-hidden="true" />
                        {t("dashboard.preview")}
                    </a>
                ) : null}
                {status.data?.has_unpublished_changes ? (
                    <CustomizeShopForm className="flex">
                        <Button type="submit" variant="secondary" size="sm" data-testid="dashboard-customize-shop">
                            {t("dashboard.publish")}
                        </Button>
                    </CustomizeShopForm>
                ) : null}
                <Link
                    href={routes.design.generate()}
                    className="inline-flex items-center gap-1 px-1 font-medium text-link text-ui hover:underline"
                    data-testid="dashboard-design-edit"
                >
                    {t("dashboard.edit")}
                    <ArrowEnd className="size-3.5" aria-hidden="true" />
                </Link>
            </div>
        </section>
    );
}

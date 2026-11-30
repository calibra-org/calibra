"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { useCanDesign } from "#/components/composer/access";
import { CustomizeShopForm, DESIGN_PAGES, type DesignPage } from "#/components/composer/customize-shop";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { ExternalLink, History, Palette } from "#/icons";
import { formatDateTime, formatNumber } from "#/lib/format";
import { useComposerStatus } from "#/lib/queries/composer";

/**
 * Store config → Shop design: the admin's door into the storefront Composer. One paragraph on how
 * it works, a page chooser and "Open the editor" (a form POST to the launch route, new tab), what is
 * live right now (version, when, by whom, unpublished changes) and where things moved. Editing
 * itself, versions and rollback all happen in the editor on the shop.
 */
export function DesignView() {
    const t = useTranslations("Composer");
    const locale = useLocale() as Locale;
    const canDesign = useCanDesign();
    const status = useComposerStatus();
    const [page, setPage] = useState<DesignPage>("home");
    const composable = status.data?.composable ?? true;

    return (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
            <Card title={t("design.title")} description={t("design.subtitle")} data-testid="design-open-card">
                <div className="flex flex-col gap-5">
                    <p className="text-muted-foreground text-sm leading-7">{t("design.intro")}</p>
                    {!canDesign ? (
                        <p role="note" className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
                            {t("design.noPermission")}
                        </p>
                    ) : null}
                    {canDesign && !composable ? (
                        <p role="note" className="rounded-md border border-info/40 bg-info/10 px-3 py-2 text-sm">
                            {t("design.notComposable")}
                        </p>
                    ) : null}
                    <div className="flex flex-col gap-2">
                        <span className="font-medium text-sm" id="design-start-on">
                            {t("design.startOn")}
                        </span>
                        <SegmentedControl<DesignPage>
                            aria-labelledby="design-start-on"
                            value={page}
                            onValueChange={setPage}
                            size="md"
                            className="self-start"
                        >
                            {DESIGN_PAGES.map((key) => (
                                <SegmentedControlItem key={key} value={key}>
                                    {t(`pages.${key}`)}
                                </SegmentedControlItem>
                            ))}
                        </SegmentedControl>
                    </div>
                    <CustomizeShopForm page={page} className="flex flex-wrap items-center gap-3">
                        <Button type="submit" disabled={!canDesign || !composable} data-testid="design-open-editor">
                            <Palette className="size-4" aria-hidden="true" />
                            {t("design.open")}
                        </Button>
                        <span className="flex items-center gap-1 text-muted-foreground text-xs">
                            <ExternalLink className="size-3.5" aria-hidden="true" />
                            {t("design.opensInNewTab")}
                        </span>
                    </CustomizeShopForm>
                </div>
            </Card>

            <div className="flex flex-col gap-6">
                <Card title={t("design.liveTitle")} isLoading={status.isPending} data-testid="design-live-card">
                    {status.isError ? (
                        <p className="text-danger text-sm">{t("design.loadFailed")}</p>
                    ) : status.data?.published ? (
                        <div className="flex flex-col gap-2 text-sm">
                            <span className="font-semibold text-base">
                                {t("design.version", { number: formatNumber(status.data.published.number, locale) })}
                            </span>
                            <span className="text-muted-foreground">
                                {t("design.publishedAt", { when: formatDateTime(status.data.published.published_at, locale) })}
                                {status.data.published.published_by
                                    ? ` ${t("design.publishedBy", { name: status.data.published.published_by.name })}`
                                    : null}
                            </span>
                            <Badge
                                variant="secondary"
                                tone={status.data.has_unpublished_changes ? "warning" : "success"}
                                className="self-start"
                            >
                                {status.data.has_unpublished_changes ? t("design.unpublished") : t("design.upToDate")}
                            </Badge>
                        </div>
                    ) : (
                        <div className="flex flex-col gap-2 text-sm">
                            <span className="text-muted-foreground">{t("design.neverPublished")}</span>
                            {status.data?.has_unpublished_changes ? (
                                <Badge variant="secondary" tone="warning" className="self-start">
                                    {t("design.unpublished")}
                                </Badge>
                            ) : null}
                        </div>
                    )}
                    <p className="mt-3 flex items-start gap-2 text-muted-foreground text-xs">
                        <History className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        {t("design.versionsHint")}
                    </p>
                </Card>
                <Card title={t("design.movedTitle")}>
                    <p className="text-muted-foreground text-sm leading-7">{t("design.movedBody")}</p>
                </Card>
            </div>
        </div>
    );
}

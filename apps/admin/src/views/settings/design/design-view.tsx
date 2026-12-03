"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { CustomizeShopForm, DESIGN_PAGES, type DesignPage } from "#/components/composer/customize-shop";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { ExternalLink, History, Palette } from "#/icons";
import { formatDateTime, formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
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
    const status = useComposerStatus();
    const [page, setPage] = useState<DesignPage>("home");
    const composable = status.data?.composable ?? true;

    return (
        <div className="grid max-w-[72rem] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
            {/** No card title: the page header already says "Shop design" and its subtitle; the card opens on the intro. */}
            <Card data-testid="design-open-card">
                <div className="flex flex-col gap-5">
                    <p className="text-muted-foreground text-body">{t("design.intro")}</p>
                    {!composable ? (
                        <p
                            role="note"
                            className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md bg-inset px-3 py-2 text-ui"
                        >
                            {t("design.notComposable")}
                            <Link href="/templates" className="text-link hover:underline">
                                {t("design.chooseTemplate")}
                            </Link>
                        </p>
                    ) : null}
                    <div className="flex flex-col gap-2">
                        <span className="font-medium text-ui" id="design-start-on">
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
                        <Button variant="primary" type="submit" disabled={!composable} data-testid="design-open-editor">
                            <Palette className="size-4" aria-hidden="true" />
                            {t("design.open")}
                        </Button>
                        <span className="flex items-center gap-1 text-muted-foreground text-meta">
                            <ExternalLink className="size-3.5" aria-hidden="true" />
                            {t("design.opensInNewTab")}
                        </span>
                    </CustomizeShopForm>
                </div>
            </Card>

            <div className="flex flex-col gap-4">
                <Card title={t("design.liveTitle")} isLoading={status.isPending} data-testid="design-live-card">
                    {status.isError ? (
                        <p className="text-danger text-ui">{t("design.loadFailed")}</p>
                    ) : status.data?.published ? (
                        <div className="flex flex-col gap-2 text-ui">
                            <span className="font-semibold text-body">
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
                        <div className="flex flex-col gap-2 text-ui">
                            <span className="text-muted-foreground">{t("design.neverPublished")}</span>
                            {status.data?.has_unpublished_changes ? (
                                <Badge variant="secondary" tone="warning" className="self-start">
                                    {t("design.unpublished")}
                                </Badge>
                            ) : null}
                        </div>
                    )}
                    <p className="mt-3 flex items-start gap-2 text-muted-foreground text-meta">
                        <History className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        {t("design.versionsHint")}
                    </p>
                </Card>
                <Card title={t("design.movedTitle")}>
                    <ul className="flex list-disc flex-col gap-1.5 ps-4 text-muted-foreground text-ui marker:text-faint">
                        <li>{t("design.movedShop")}</li>
                        <li>{t("design.movedAdmin")}</li>
                    </ul>
                </Card>
            </div>
        </div>
    );
}

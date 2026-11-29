"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Badge } from "#/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#/components/ui/tabs";
import { ArrowEnd, CircleSlash, Info, MinusCircle, Plus, RefreshCw, TriangleAlert, XCircle } from "#/icons";
import { formatMoney, formatNumber } from "#/lib/format";
import type { AnomalyFinding, PreviewFailure, PreviewResult, PreviewUpdate } from "#/lib/imports/types";
import { cn } from "#/lib/utils";

import type { EffectiveOutcome, ReviewChoice } from "./import-mode";

const PANEL_CLASS = "col-start-1 row-start-1 p-4 sm:p-5 [&[hidden]]:invisible [&[hidden]]:block";

export type OutcomeTab = "create" | "update" | "skip" | "fail" | "warnings";

export interface OutcomeTabsProps {
    preview: PreviewResult;
    choice: ReviewChoice;
    outcome: EffectiveOutcome;
    tab: OutcomeTab;
    onTabChange: (tab: OutcomeTab) => void;
    /** A newer preview is on its way: the numbers stay readable but recede. */
    pending: boolean;
}

/**
 * The review step's single summary: five outcome tabs whose labels ARE the counts (after the
 * chosen mode and warning policy), above one fixed-height detail panel. Switching tabs swaps only
 * the panel's contents — the panel scrolls internally, so the page never grows or shrinks.
 */
export function OutcomeTabs({ preview, choice, outcome, tab, onTabChange, pending }: OutcomeTabsProps): React.JSX.Element {
    const t = useTranslations("ProductsImport.preview");
    const locale = useLocale() as Locale;
    const fmt = (n: number) => formatNumber(n, locale);
    const flaggedRows = new Set(preview.warnings.flatMap((finding) => finding.rowNumbers)).size;

    const tabs: Array<{ key: OutcomeTab; count: number; icon: ReactNode; tone: string }> = [
        { key: "create", count: outcome.create, icon: <Plus aria-hidden />, tone: "text-success" },
        { key: "update", count: outcome.update, icon: <RefreshCw aria-hidden />, tone: "text-info" },
        { key: "skip", count: outcome.skip, icon: <MinusCircle aria-hidden />, tone: "text-muted-foreground" },
        { key: "fail", count: outcome.fail, icon: <XCircle aria-hidden />, tone: "text-destructive" },
        { key: "warnings", count: flaggedRows, icon: <TriangleAlert aria-hidden />, tone: "text-warning" },
    ];

    return (
        <Tabs variant="line" value={tab} onValueChange={(value) => onTabChange(value as OutcomeTab)} className="gap-0">
            <TabsList scrollable className="w-full px-2 sm:px-3">
                {tabs.map((item) => (
                    <TabsTrigger key={item.key} value={item.key} className="h-auto flex-col items-start gap-0.5 px-3 pt-3 pb-2.5">
                        <span
                            className={cn(
                                "font-semibold text-2xl text-foreground tabular-nums leading-none transition-opacity duration-(--duration-regular)",
                                pending && "opacity-40",
                            )}
                        >
                            {fmt(item.count)}
                        </span>
                        <span className="flex items-center gap-1 text-xs">
                            <span className={cn("[&_svg]:size-3.5", item.count > 0 ? item.tone : "text-muted-foreground")}>
                                {item.icon}
                            </span>
                            {t(`tab.${item.key}`)}
                        </span>
                    </TabsTrigger>
                ))}
            </TabsList>

            {/** All five panels share one grid cell; the inactive ones stay laid out but invisible, so switching tabs moves nothing. */}
            <div
                className={cn(
                    "grid h-80 overflow-y-auto overscroll-contain transition-opacity duration-(--duration-regular)",
                    pending && "opacity-60",
                )}
            >
                <TabsContent keepMounted value="create" className={PANEL_CLASS}>
                    <CreatePanel outcome={outcome} choice={choice} />
                </TabsContent>
                <TabsContent keepMounted value="update" className={PANEL_CLASS}>
                    <UpdatePanel preview={preview} outcome={outcome} choice={choice} />
                </TabsContent>
                <TabsContent keepMounted value="skip" className={PANEL_CLASS}>
                    <SkipPanel preview={preview} outcome={outcome} />
                </TabsContent>
                <TabsContent keepMounted value="fail" className={PANEL_CLASS}>
                    <FailPanel failures={preview.failures} total={outcome.fail} />
                </TabsContent>
                <TabsContent keepMounted value="warnings" className={PANEL_CLASS}>
                    <WarningsPanel warnings={preview.warnings} choice={choice} />
                </TabsContent>
            </div>
        </Tabs>
    );
}

/** Pick the tab that most deserves a first look: problems first, then changes to existing data. */
export function initialOutcomeTab(preview: PreviewResult): OutcomeTab {
    if (preview.totals.fail > 0) return "fail";
    if (preview.totals.warnings > 0) return "warnings";
    if (preview.totals.update > 0) return "update";
    return "create";
}

function PanelNote({ icon, children }: { icon: ReactNode; children: ReactNode }): React.JSX.Element {
    return (
        <div className="flex h-full min-h-60 flex-col items-center justify-center gap-2 text-center text-muted-foreground text-sm">
            <span className="text-muted-foreground/70 [&_svg]:size-6">{icon}</span>
            <div className="max-w-sm">{children}</div>
        </div>
    );
}

function CreatePanel({ outcome, choice }: { outcome: EffectiveOutcome; choice: ReviewChoice }): React.JSX.Element {
    const t = useTranslations("ProductsImport.preview");
    const locale = useLocale() as Locale;
    if (choice.mode === "updateOnly") {
        return (
            <PanelNote icon={<CircleSlash aria-hidden />}>
                {t("createSkippedByMode", { count: outcome.skippedByMode, n: formatNumber(outcome.skippedByMode, locale) })}
            </PanelNote>
        );
    }
    if (outcome.create === 0) return <PanelNote icon={<Info aria-hidden />}>{t("noCreate")}</PanelNote>;
    return (
        <PanelNote icon={<Plus aria-hidden />}>
            <p className="text-foreground">
                {t("createSummary", { count: outcome.create, n: formatNumber(outcome.create, locale) })}
            </p>
            <p className="mt-1 text-xs">{t("createHint")}</p>
        </PanelNote>
    );
}

function UpdatePanel({
    preview,
    outcome,
    choice,
}: {
    preview: PreviewResult;
    outcome: EffectiveOutcome;
    choice: ReviewChoice;
}): React.JSX.Element {
    const t = useTranslations("ProductsImport.preview");
    const locale = useLocale() as Locale;
    if (choice.mode === "createOnly") {
        return <PanelNote icon={<CircleSlash aria-hidden />}>{t("updateOffInMode")}</PanelNote>;
    }
    if (outcome.update === 0) return <PanelNote icon={<Info aria-hidden />}>{t("noUpdates")}</PanelNote>;
    const listed = preview.updatesPreview;
    const unlisted = Math.max(0, preview.totals.update - listed.length);
    return (
        <div className="flex flex-col gap-2">
            <ul className="flex flex-col divide-y rounded-md border">
                {listed.map((row) => (
                    <UpdateRow key={`${row.sku}-${row.rowNumber}`} row={row} />
                ))}
            </ul>
            {unlisted > 0 ? (
                <p className="text-muted-foreground text-xs">
                    {listed.length === 0
                        ? t("updateUnchanged", { count: unlisted, n: formatNumber(unlisted, locale) })
                        : t("updateMore", { count: unlisted, n: formatNumber(unlisted, locale) })}
                </p>
            ) : null}
        </div>
    );
}

function UpdateRow({ row }: { row: PreviewUpdate }): React.JSX.Element {
    const t = useTranslations("ProductsImport.preview");
    const tField = useTranslations("ProductsImport.fields");
    const locale = useLocale() as Locale;
    const isMoney = (field: string) => field === "regular_price" || field === "sale_price";
    const show = (field: string, value: string | null) => {
        if (value === null || value === "") return "—";
        if (isMoney(field) && !Number.isNaN(Number(value))) return formatMoney(Number(value), locale);
        return value;
    };
    return (
        <li className="flex flex-col gap-1.5 px-3 py-2.5">
            <div className="flex items-baseline justify-between gap-2">
                <bdi className="font-medium font-mono text-sm">{row.sku}</bdi>
                <span className="text-muted-foreground text-xs">{t("rowLabel", { n: formatNumber(row.rowNumber, locale) })}</span>
            </div>
            <dl className="flex flex-col gap-1 text-sm">
                {row.diffs.map((diff) => (
                    <div key={diff.field} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <dt className="text-muted-foreground">
                            {tField.has(`${diff.field}.label`) ? tField(`${diff.field}.label`) : diff.field}
                        </dt>
                        <dd className="flex flex-wrap items-center gap-1.5">
                            <bdi className="text-muted-foreground line-through decoration-muted-foreground/50">
                                {show(diff.field, diff.oldValue)}
                            </bdi>
                            <ArrowEnd className="size-3.5 text-muted-foreground" aria-label={t("changesTo")} />
                            <bdi className="font-medium">{show(diff.field, diff.newValue)}</bdi>
                            {diff.percentChange !== null ? (
                                <Badge
                                    variant="secondary"
                                    tone={diff.percentChange > 0 ? "warning" : "info"}
                                    className="font-normal text-[11px] tabular-nums"
                                >
                                    {diff.percentChange > 0 ? "+" : ""}
                                    {formatNumber(Math.round(diff.percentChange * 10) / 10, locale)}٪
                                </Badge>
                            ) : null}
                        </dd>
                    </div>
                ))}
            </dl>
        </li>
    );
}

function SkipPanel({ preview, outcome }: { preview: PreviewResult; outcome: EffectiveOutcome }): React.JSX.Element {
    const t = useTranslations("ProductsImport.preview");
    const locale = useLocale() as Locale;
    if (outcome.skip === 0) return <PanelNote icon={<Info aria-hidden />}>{t("noSkip")}</PanelNote>;
    const fileSkipsUnlisted = Math.max(0, outcome.skippedByFile - preview.skips.length);
    return (
        <div className="flex flex-col gap-3">
            <ul className="flex flex-col divide-y rounded-md border text-sm">
                {outcome.skippedByMode > 0 ? (
                    <SkipGroup count={outcome.skippedByMode} label={t("skipGroup.mode")} help={t("skipGroupHelp.mode")} />
                ) : null}
                {outcome.skippedByWarnings > 0 ? (
                    <SkipGroup
                        count={outcome.skippedByWarnings}
                        label={t("skipGroup.warnings")}
                        help={t("skipGroupHelp.warnings")}
                    />
                ) : null}
                {preview.skips.map((skip) => (
                    <li key={`${skip.rowNumber}-${skip.code}`} className="flex flex-col gap-0.5 px-3 py-2.5">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="flex items-center gap-2">
                                <Badge variant="outline" className="font-normal text-xs">
                                    {t(`skipReason.${skip.code}`)}
                                </Badge>
                                <bdi className="font-mono text-sm">{skip.sku ?? "—"}</bdi>
                            </span>
                            <span className="text-muted-foreground text-xs">
                                {t("rowLabel", { n: formatNumber(skip.rowNumber, locale) })}
                            </span>
                        </div>
                        <p className="text-muted-foreground text-xs">{t(`skipReasonHelp.${skip.code}`)}</p>
                    </li>
                ))}
            </ul>
            {fileSkipsUnlisted > 0 ? (
                <p className="text-muted-foreground text-xs">
                    {t("skipMore", { count: fileSkipsUnlisted, n: formatNumber(fileSkipsUnlisted, locale) })}
                </p>
            ) : null}
        </div>
    );
}

function SkipGroup({ count, label, help }: { count: number; label: string; help: string }): React.JSX.Element {
    const locale = useLocale() as Locale;
    return (
        <li className="flex items-start justify-between gap-3 px-3 py-2.5">
            <div className="flex flex-col gap-0.5">
                <span className="font-medium">{label}</span>
                <span className="text-muted-foreground text-xs">{help}</span>
            </div>
            <span className="font-semibold tabular-nums">{formatNumber(count, locale)}</span>
        </li>
    );
}

function FailPanel({ failures, total }: { failures: PreviewFailure[]; total: number }): React.JSX.Element {
    const t = useTranslations("ProductsImport.preview");
    const locale = useLocale() as Locale;
    if (total === 0) return <PanelNote icon={<Info aria-hidden />}>{t("noFail")}</PanelNote>;
    return (
        <div className="flex flex-col gap-3">
            <p className="text-muted-foreground text-xs">{t("failHint")}</p>
            <ul className="flex flex-col divide-y rounded-md border text-sm">
                {failures.map((failure) => (
                    <li
                        key={`${failure.rowNumber}-${failure.columnName ?? "row"}-${failure.code}`}
                        className="flex flex-col gap-0.5 px-3 py-2.5"
                    >
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="flex items-center gap-2">
                                <XCircle className="size-4 text-destructive" aria-hidden />
                                <span className="font-medium">
                                    {t.has(`failureCode.${failure.code}`) ? t(`failureCode.${failure.code}`) : failure.message}
                                </span>
                            </span>
                            <span className="text-muted-foreground text-xs">
                                {t("rowLabel", { n: formatNumber(failure.rowNumber, locale) })}
                            </span>
                        </div>
                        <p className="flex flex-wrap gap-x-2 text-muted-foreground text-xs">
                            {failure.sku !== null ? <bdi className="font-mono">{failure.sku}</bdi> : null}
                            {failure.columnName !== null ? (
                                <span>
                                    {t("failColumn")} <bdi>{failure.columnName}</bdi>
                                </span>
                            ) : null}
                            {failure.originalValue !== null ? (
                                <span>
                                    {t("failValue")} «<bdi>{failure.originalValue}</bdi>»
                                </span>
                            ) : null}
                        </p>
                    </li>
                ))}
            </ul>
        </div>
    );
}

function WarningsPanel({ warnings, choice }: { warnings: AnomalyFinding[]; choice: ReviewChoice }): React.JSX.Element {
    const t = useTranslations("ProductsImport.preview");
    const tField = useTranslations("ProductsImport.fields");
    const locale = useLocale() as Locale;
    if (warnings.length === 0) return <PanelNote icon={<Info aria-hidden />}>{t("noWarnings")}</PanelNote>;
    return (
        <div className="flex flex-col gap-3">
            <p className="text-muted-foreground text-xs">
                {choice.warningRows === "skip" ? t("warningsSkipped") : t("warningsImported")}
            </p>
            <ul className="flex flex-col divide-y rounded-md border text-sm">
                {warnings.map((finding) => (
                    <li
                        key={`${finding.code}-${finding.field ?? "row"}-${finding.rowNumbers.join("_")}`}
                        className="flex flex-col gap-0.5 px-3 py-2.5"
                    >
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="flex items-center gap-2">
                                <TriangleAlert className="size-4 text-warning" aria-hidden />
                                <span className="font-medium">{t(`anomaly.${finding.code}`)}</span>
                            </span>
                            <span className="text-muted-foreground text-xs">
                                {t("rowsList", {
                                    count: finding.rowNumbers.length,
                                    rows: finding.rowNumbers
                                        .slice(0, 5)
                                        .map((n) => formatNumber(n, locale))
                                        .join("، "),
                                })}
                            </span>
                        </div>
                        <p className="flex flex-wrap gap-x-2 text-muted-foreground text-xs">
                            <span>{t(`anomalyHelp.${finding.code}`)}</span>
                            {finding.sku !== undefined ? <bdi className="font-mono">{finding.sku}</bdi> : null}
                            {finding.field !== undefined && tField.has(`${finding.field}.label`) ? (
                                <span>· {tField(`${finding.field}.label`)}</span>
                            ) : null}
                        </p>
                    </li>
                ))}
            </ul>
        </div>
    );
}

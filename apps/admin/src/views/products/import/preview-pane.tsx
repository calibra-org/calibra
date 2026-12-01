"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Badge } from "#/components/ui/badge";
import { EmptyState } from "#/components/ui/empty-state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#/components/ui/tabs";
import { ArrowEnd, CheckCircle2, CircleSlash, Info, MinusCircle, Plus, RefreshCw, TriangleAlert, XCircle } from "#/icons";
import { formatMoney, formatNumber } from "#/lib/format";
import type { AnomalyFinding, PreviewFailure, PreviewResult, PreviewUpdate } from "#/lib/imports/types";
import { cn } from "#/lib/utils";
import { SlugChip } from "#/views/products/_taxonomy-shared/slug-chip";

import type { EffectiveOutcome, ReviewChoice } from "./import-mode";
import { OutcomeMeta, OutcomeNote, OutcomeRow } from "./outcome-row";

const PANEL_CLASS = "col-start-1 row-start-1 self-start [&[hidden]]:invisible [&[hidden]]:block";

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
            {/**
             * Linear-style view pills: each outcome is a compact pill (icon, label, count badge) and the
             * active one is filled — no underline, no oversized numbers. The sentence in the action bar
             * already states the totals, so the pills only need to identify and switch the lists.
             * Empty outcomes stay selectable but read muted.
             */}
            <div className="border-border border-b px-4 py-3 sm:px-5">
                <TabsList scrollable withIndicator={false} withBorder={false} className="min-h-0 gap-1.5">
                    {tabs.map((item) => {
                        const empty = item.count === 0;
                        return (
                            <TabsTrigger
                                key={item.key}
                                value={item.key}
                                className={cn(
                                    "group/pill h-8 gap-1.5 rounded-md border border-transparent px-2.5 text-ui",
                                    "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                                    "data-[active]:border-border data-[active]:bg-accent data-[active]:text-foreground",
                                    empty && "opacity-60 data-[active]:opacity-100",
                                )}
                            >
                                <span className={cn("[&_svg]:size-3.5", empty ? "text-muted-foreground" : item.tone)}>
                                    {item.icon}
                                </span>
                                <span>{t(`tab.${item.key}`)}</span>
                                <span
                                    className={cn(
                                        "min-w-5 rounded-full bg-muted px-1.5 text-center font-medium text-meta tabular-nums leading-5",
                                        "group-data-[active]/pill:bg-background transition-opacity duration-(--duration-regular)",
                                        pending && "opacity-40",
                                    )}
                                >
                                    {fmt(item.count)}
                                </span>
                            </TabsTrigger>
                        );
                    })}
                </TabsList>
            </div>

            {/**
             * All five panels share one grid cell; the inactive ones stay laid out but invisible, so the
             * cell is as tall as the tallest list and switching tabs moves nothing. No inner scroll box:
             * a fixed-height `overflow-y-auto` here sized its scroll range by the tallest (hidden) panel
             * and, with `overscroll-contain`, swallowed wheel events so the page wouldn't scroll.
             */}
            <div className={cn("grid min-h-80 transition-opacity duration-(--duration-regular)", pending && "opacity-60")}>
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

type IconComponent = typeof Info;

/** A tab with nothing to list: the panel's whole height, centred, in the shared empty-state voice. */
function PanelEmpty({
    icon,
    title,
    description,
}: {
    icon: IconComponent;
    title: ReactNode;
    description?: ReactNode;
}): React.JSX.Element {
    return (
        <EmptyState
            icon={icon}
            title={title}
            description={description}
            className="min-h-80 justify-center rounded-none border-0 bg-transparent p-6 text-ui"
        />
    );
}

function CreatePanel({ outcome, choice }: { outcome: EffectiveOutcome; choice: ReviewChoice }): React.JSX.Element {
    const t = useTranslations("ProductsImport.preview");
    const locale = useLocale() as Locale;
    if (choice.mode === "updateOnly") {
        return (
            <PanelEmpty
                icon={CircleSlash}
                title={t("createSkippedByMode", { count: outcome.skippedByMode, n: formatNumber(outcome.skippedByMode, locale) })}
            />
        );
    }
    if (outcome.create === 0) return <PanelEmpty icon={Info} title={t("noCreate")} />;
    return (
        <PanelEmpty
            icon={Plus}
            title={t("createSummary", { count: outcome.create, n: formatNumber(outcome.create, locale) })}
            description={t("createHint")}
        />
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
    if (choice.mode === "createOnly") return <PanelEmpty icon={CircleSlash} title={t("updateOffInMode")} />;
    if (outcome.update === 0) return <PanelEmpty icon={Info} title={t("noUpdates")} />;
    const listed = preview.updatesPreview;
    const unlisted = Math.max(0, preview.totals.update - listed.length);
    if (listed.length === 0) {
        return (
            <PanelEmpty icon={RefreshCw} title={t("updateUnchanged", { count: unlisted, n: formatNumber(unlisted, locale) })} />
        );
    }
    return (
        <div>
            <ul className="divide-y">
                {listed.map((row) => (
                    <UpdateRow key={`${row.sku}-${row.rowNumber}`} row={row} />
                ))}
            </ul>
            {unlisted > 0 ? (
                <OutcomeNote position="bottom">
                    {t("updateMore", { count: unlisted, n: formatNumber(unlisted, locale) })}
                </OutcomeNote>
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
        <OutcomeRow
            icon={<RefreshCw />}
            tone="info"
            title={<SlugChip value={row.sku} className="text-foreground" />}
            rowLabel={t("rowLabel", { n: formatNumber(row.rowNumber, locale) })}
        >
            <dl className="flex flex-col gap-1 text-ui leading-5">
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
                                    className="py-px font-normal tabular-nums"
                                >
                                    {diff.percentChange > 0 ? "+" : ""}
                                    {formatNumber(Math.round(diff.percentChange * 10) / 10, locale)}٪
                                </Badge>
                            ) : null}
                        </dd>
                    </div>
                ))}
            </dl>
        </OutcomeRow>
    );
}

function SkipPanel({ preview, outcome }: { preview: PreviewResult; outcome: EffectiveOutcome }): React.JSX.Element {
    const t = useTranslations("ProductsImport.preview");
    const locale = useLocale() as Locale;
    if (outcome.skip === 0) return <PanelEmpty icon={Info} title={t("noSkip")} />;
    const fileSkipsUnlisted = Math.max(0, outcome.skippedByFile - preview.skips.length);
    const fmt = (n: number) => formatNumber(n, locale);
    return (
        <div>
            <ul className="divide-y">
                {outcome.skippedByMode > 0 ? (
                    <OutcomeRow
                        icon={<MinusCircle />}
                        title={t("skipGroup.mode")}
                        rowLabel={fmt(outcome.skippedByMode)}
                        description={t("skipGroupHelp.mode")}
                    />
                ) : null}
                {outcome.skippedByWarnings > 0 ? (
                    <OutcomeRow
                        icon={<MinusCircle />}
                        title={t("skipGroup.warnings")}
                        rowLabel={fmt(outcome.skippedByWarnings)}
                        description={t("skipGroupHelp.warnings")}
                    />
                ) : null}
                {preview.skips.map((skip) => (
                    <OutcomeRow
                        key={`${skip.rowNumber}-${skip.code}`}
                        icon={<MinusCircle />}
                        title={t(`skipReason.${skip.code}`)}
                        rowLabel={t("rowLabel", { n: fmt(skip.rowNumber) })}
                        description={t(`skipReasonHelp.${skip.code}`)}
                        meta={<OutcomeMeta sku={skip.sku} />}
                    />
                ))}
            </ul>
            {fileSkipsUnlisted > 0 ? (
                <OutcomeNote position="bottom">
                    {t("skipMore", { count: fileSkipsUnlisted, n: fmt(fileSkipsUnlisted) })}
                </OutcomeNote>
            ) : null}
        </div>
    );
}

function FailPanel({ failures, total }: { failures: PreviewFailure[]; total: number }): React.JSX.Element {
    const t = useTranslations("ProductsImport.preview");
    const locale = useLocale() as Locale;
    if (total === 0) return <PanelEmpty icon={CheckCircle2} title={t("noFail")} />;
    return (
        <div>
            <OutcomeNote>{t("failHint")}</OutcomeNote>
            <ul className="divide-y">
                {failures.map((failure) => (
                    <OutcomeRow
                        key={`${failure.rowNumber}-${failure.columnName ?? "row"}-${failure.code}`}
                        icon={<XCircle />}
                        tone="danger"
                        title={t.has(`failureCode.${failure.code}`) ? t(`failureCode.${failure.code}`) : failure.message}
                        rowLabel={t("rowLabel", { n: formatNumber(failure.rowNumber, locale) })}
                        meta={
                            <OutcomeMeta
                                sku={failure.sku}
                                field={failure.columnName}
                                fieldPrefix={t("failColumn")}
                                value={failure.originalValue}
                                valuePrefix={t("failValue")}
                            />
                        }
                    />
                ))}
            </ul>
        </div>
    );
}

function WarningsPanel({ warnings, choice }: { warnings: AnomalyFinding[]; choice: ReviewChoice }): React.JSX.Element {
    const t = useTranslations("ProductsImport.preview");
    const tField = useTranslations("ProductsImport.fields");
    const locale = useLocale() as Locale;
    if (warnings.length === 0) return <PanelEmpty icon={CheckCircle2} title={t("noWarnings")} />;
    return (
        <div>
            <OutcomeNote>{choice.warningRows === "skip" ? t("warningsSkipped") : t("warningsImported")}</OutcomeNote>
            <ul className="divide-y">
                {warnings.map((finding) => (
                    <OutcomeRow
                        key={`${finding.code}-${finding.field ?? "row"}-${finding.rowNumbers.join("_")}`}
                        icon={<TriangleAlert />}
                        tone="warning"
                        title={t(`anomaly.${finding.code}`)}
                        rowLabel={t("rowsList", {
                            count: finding.rowNumbers.length,
                            rows: finding.rowNumbers
                                .slice(0, 5)
                                .map((n) => formatNumber(n, locale))
                                .join("، "),
                        })}
                        description={t(`anomalyHelp.${finding.code}`)}
                        meta={
                            <OutcomeMeta
                                sku={finding.sku}
                                field={
                                    finding.field !== undefined && tField.has(`${finding.field}.label`)
                                        ? tField(`${finding.field}.label`)
                                        : finding.field
                                }
                            />
                        }
                    />
                ))}
            </ul>
        </div>
    );
}

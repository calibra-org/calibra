"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "#/components/ui/button";
import { Spinner } from "#/components/ui/spinner";
import { TableHead } from "#/components/ui/table";
import {
    ArrowEnd,
    ArrowStart,
    CheckCircle2,
    CircleDashed,
    Eraser,
    History,
    Pencil,
    Sparkles,
    TriangleAlert,
    Wand2,
} from "#/icons";
import { formatNumber } from "#/lib/format";
import { previewImport } from "#/lib/imports/api";
import type { PreviewResult } from "#/lib/imports/types";
import { useShopSlug } from "#/lib/shop/shop-context";
import { cn } from "#/lib/utils";

import { buildChecklist, type ChecklistItem, type MappingChecklist, type MappingOrigin, suggestMapping } from "./column-mapping";
import { DestinationPicker } from "./destination-picker";
import { previewKeyFor } from "./import-mode";
import { WizardFooter } from "./wizard-footer";
import type { MappingState } from "./wizard-state";

export interface StepMappingProps {
    state: MappingState;
    onChange: (next: Partial<MappingState>) => void;
    /** Back to the upload step to pick a different file. */
    onBack: () => void;
    /** Hand-off to the review step with the preview for the remembered import mode. */
    onReview: (preview: PreviewResult) => void;
}

/**
 * Step 2 — confirm how the file's columns map onto product fields. Suggestions are applied before
 * the operator arrives, so for a well-formed file this step is a glance and a click. A fixed
 * checklist beside the table ticks the fields that matter as they get mapped; nothing above the
 * table appears or disappears, so the rows never move under the cursor.
 */
export function StepMapping({ state, onChange, onBack, onReview }: StepMappingProps): React.JSX.Element {
    const t = useTranslations("ProductsImport.mapping");
    const locale = useLocale() as Locale;
    const shop = useShopSlug();

    const [previewLoading, setPreviewLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const abortRef = useRef<AbortController | null>(null);

    useEffect(() => () => abortRef.current?.abort(), []);

    const checklist = useMemo(() => buildChecklist(state.headers, state.mapping), [state.headers, state.mapping]);
    const duplicateColumns = useMemo(() => {
        const byColumn = new Map<string, string>();
        for (const dup of checklist.duplicates) {
            dup.columns.forEach((column, idx) => {
                const other = dup.columns[idx === 0 ? 1 : 0];
                if (other !== undefined) byColumn.set(column, other);
            });
        }
        return byColumn;
    }, [checklist.duplicates]);

    const updateMapping = useCallback(
        (header: string, value: string | null) => {
            onChange({
                mapping: { ...state.mapping, [header]: value },
                origins: { ...state.origins, [header]: value === null ? "none" : "manual" },
            });
        },
        [onChange, state.mapping, state.origins],
    );

    const handleUseSuggestions = useCallback(() => {
        const mapping = suggestMapping(state.headers);
        const origins: Record<string, MappingOrigin> = {};
        for (const header of state.headers) origins[header] = mapping[header] === null ? "none" : "suggested";
        onChange({ mapping, origins });
    }, [onChange, state.headers]);

    const handleClearAll = useCallback(() => {
        const mapping: Record<string, string | null> = {};
        const origins: Record<string, MappingOrigin> = {};
        for (const header of state.headers) {
            mapping[header] = null;
            origins[header] = "none";
        }
        onChange({ mapping, origins });
    }, [onChange, state.headers]);

    const handleContinue = useCallback(async () => {
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setError(null);
        setPreviewLoading(true);
        try {
            const response = await previewImport(
                { import_id: state.importRow.id, mapping: state.mapping, update_existing: previewKeyFor(state.choice.mode) },
                locale,
                shop,
                controller.signal,
            );
            if (!controller.signal.aborted) onReview(response.data);
        } catch (err) {
            if (controller.signal.aborted) return;
            setError(err instanceof Error ? err.message : t("previewFailed"));
        } finally {
            if (!controller.signal.aborted) setPreviewLoading(false);
        }
    }, [locale, shop, onReview, state.choice.mode, state.importRow.id, state.mapping, t]);

    const footerStatus = footerStatusText({ error, loading: previewLoading, checklist, total: state.headers.length, t, locale });

    return (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_17rem] xl:items-start">
            <section className="order-2 min-w-0 rounded-lg border bg-card text-card-foreground xl:order-1">
                <header className="flex flex-wrap items-start justify-between gap-3 border-b p-4 sm:p-5">
                    <div className="flex min-w-0 flex-col gap-1">
                        <h2 className="font-semibold text-heading">{t("title")}</h2>
                        <FileFacts state={state} />
                    </div>
                    <div className="flex items-center gap-1">
                        <Button size="sm" variant="ghost" onClick={handleUseSuggestions}>
                            <Wand2 aria-hidden />
                            {t("toolbar.useSuggestions")}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={handleClearAll}>
                            <Eraser aria-hidden />
                            {t("toolbar.clearAll")}
                        </Button>
                    </div>
                </header>

                <table className="w-full text-ui md:table-fixed">
                    <caption className="sr-only">{t("tableCaption")}</caption>
                    <thead className="max-md:hidden">
                        <tr>
                            <TableHead scope="col" className="px-5">
                                {t("columnHeader")}
                            </TableHead>
                            <TableHead scope="col" className="w-60">
                                {t("destinationHeader")}
                            </TableHead>
                            <TableHead scope="col" className="w-40 px-5">
                                {t("statusHeader")}
                            </TableHead>
                        </tr>
                    </thead>
                    <tbody className="divide-y">
                        {state.headers.map((header) => {
                            const value = state.mapping[header] ?? null;
                            return (
                                <tr key={header} className="max-md:grid max-md:grid-cols-1 max-md:gap-2 max-md:px-4 max-md:py-3">
                                    <td className="min-w-0 px-5 py-2.5 align-middle max-md:p-0">
                                        <div className="flex min-w-0 flex-col">
                                            <bdi
                                                className={cn(
                                                    "block truncate font-medium leading-5",
                                                    value === null && "text-muted-foreground",
                                                )}
                                            >
                                                {header}
                                            </bdi>
                                            <SamplesLine values={state.samples[header] ?? []} />
                                        </div>
                                    </td>
                                    <td className="px-3 py-2.5 align-middle max-md:p-0">
                                        <DestinationPicker
                                            value={value}
                                            label={t("pickerLabel", { column: header })}
                                            onChange={(next) => updateMapping(header, next)}
                                        />
                                    </td>
                                    <td className="px-5 py-2.5 align-middle max-md:p-0">
                                        <RowStatus
                                            origin={state.origins[header] ?? "none"}
                                            mapped={value !== null}
                                            duplicateOf={duplicateColumns.get(header) ?? null}
                                        />
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </section>

            <ChecklistPanel checklist={checklist} className="order-1 xl:sticky xl:top-4 xl:order-2" />

            <WizardFooter
                status={footerStatus}
                tone={error !== null ? "danger" : "default"}
                back={
                    <Button variant="ghost" onClick={onBack}>
                        <ArrowStart aria-hidden />
                        {t("back")}
                    </Button>
                }
                primary={
                    <Button
                        variant="primary"
                        onClick={handleContinue}
                        disabled={previewLoading}
                        disabledReason={
                            checklist.canContinue ? undefined : t.rich("footer.needKey", { bdi: (chunks) => <bdi>{chunks}</bdi> })
                        }
                    >
                        {t("continueToReview")}
                        {previewLoading ? <Spinner /> : <ArrowEnd aria-hidden />}
                    </Button>
                }
            />
        </div>
    );
}

function footerStatusText(args: {
    error: string | null;
    loading: boolean;
    checklist: MappingChecklist;
    total: number;
    t: ReturnType<typeof useTranslations<"ProductsImport.mapping">>;
    locale: Locale;
}): ReactNode {
    const { error, loading, checklist, total, t, locale } = args;
    if (error !== null) return error;
    if (loading) return t("footer.previewing");
    if (!checklist.canContinue) return t.rich("footer.needKey", { bdi: (chunks) => <bdi>{chunks}</bdi> });
    return t("footer.mappedOfTotal", { mapped: formatNumber(checklist.mappedCount, locale), total: formatNumber(total, locale) });
}

/** File name, row count and the encoding / delimiter the server detected — the facts to sanity-check garbled text against. */
function FileFacts({ state }: { state: MappingState }): React.JSX.Element {
    const t = useTranslations("ProductsImport.mapping.file");
    const locale = useLocale() as Locale;
    const row = state.importRow;
    const delimiterKey = delimiterName(row.detected_delimiter);
    return (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-muted-foreground text-meta">
            <bdi className="max-w-64 truncate font-medium text-foreground">{row.original_filename}</bdi>
            <span aria-hidden>·</span>
            <span>{t("rows", { count: row.total_rows, n: formatNumber(row.total_rows, locale) })}</span>
            {row.detected_encoding !== "" && row.detected_encoding !== "auto" ? (
                <>
                    <span aria-hidden>·</span>
                    <bdi>{row.detected_encoding.toUpperCase()}</bdi>
                </>
            ) : null}
            {delimiterKey !== null ? (
                <>
                    <span aria-hidden>·</span>
                    <span>{t(`delimiter.${delimiterKey}`)}</span>
                </>
            ) : null}
            {state.presetMatch !== null ? (
                <>
                    <span aria-hidden>·</span>
                    <span className="inline-flex items-center gap-1">
                        <History className="size-3.5" aria-hidden />
                        {t("presetUsed")}
                    </span>
                </>
            ) : null}
        </p>
    );
}

function delimiterName(delimiter: string): "comma" | "semicolon" | "tab" | null {
    if (delimiter === ",") return "comma";
    if (delimiter === ";") return "semicolon";
    if (delimiter === "\t" || delimiter === "tab") return "tab";
    return null;
}

function SamplesLine({ values }: { values: string[] }): React.JSX.Element {
    const t = useTranslations("ProductsImport.mapping");
    const filled = values.filter((v) => v.trim() !== "");
    if (filled.length === 0) {
        return <span className="block text-muted-foreground text-meta leading-4">{t("samplesEmpty")}</span>;
    }
    return (
        <span className="block truncate text-muted-foreground text-meta leading-4" title={filled.join(" · ")}>
            {filled.slice(0, 3).map((value, idx) => (
                <span key={`${idx}-${value}`}>
                    {idx > 0 ? <span aria-hidden> · </span> : null}
                    <bdi>{value}</bdi>
                </span>
            ))}
        </span>
    );
}

/** One fixed-height status per row: where the destination came from, or why it needs a second look. */
function RowStatus({
    origin,
    mapped,
    duplicateOf,
}: {
    origin: MappingOrigin;
    mapped: boolean;
    duplicateOf: string | null;
}): React.JSX.Element {
    const t = useTranslations("ProductsImport.mapping.status");
    const bdi = (chunks: ReactNode) => <bdi>{chunks}</bdi>;
    let icon: ReactNode;
    let text: ReactNode;
    let tone = "text-muted-foreground";
    if (duplicateOf !== null) {
        icon = <TriangleAlert className="size-3.5 shrink-0" aria-hidden />;
        text = t.rich("duplicate", { column: duplicateOf, bdi });
        tone = "text-warning";
    } else if (!mapped) {
        icon = <CircleDashed className="size-3.5 shrink-0" aria-hidden />;
        text = t("notImported");
    } else if (origin === "suggested") {
        icon = <Sparkles className="size-3.5 shrink-0" aria-hidden />;
        text = t("suggested");
        tone = "text-accent-subtle-foreground";
    } else if (origin === "preset") {
        icon = <History className="size-3.5 shrink-0" aria-hidden />;
        text = t("preset");
    } else {
        icon = <Pencil className="size-3.5 shrink-0" aria-hidden />;
        text = t("manual");
        tone = "text-foreground";
    }
    return (
        <span className={cn("flex min-h-5 items-center gap-1.5 text-meta", tone)}>
            {icon}
            <span className="truncate">{text}</span>
        </span>
    );
}

/** The three fields that decide what the import can do. Always the same three rows, so ticking never reflows. */
function ChecklistPanel({ checklist, className }: { checklist: MappingChecklist; className?: string }): React.JSX.Element {
    const t = useTranslations("ProductsImport.mapping.checklist");
    const tField = useTranslations("ProductsImport.fields");
    const locale = useLocale() as Locale;
    const bdi = (chunks: ReactNode) => <bdi>{chunks}</bdi>;
    const firstDuplicate = checklist.duplicates[0];
    return (
        <aside
            aria-labelledby="mapping-checklist-title"
            className={cn("rounded-lg border bg-card p-4 text-card-foreground ", className)}
        >
            <h3 id="mapping-checklist-title" className="font-semibold text-ui">
                {t("title")}
            </h3>
            <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3 xl:grid-cols-1">
                {checklist.items.map((item) => (
                    <ChecklistRow key={item.field} item={item} label={tField(`${item.field}.label`)} />
                ))}
            </ul>
            <p
                className={cn(
                    "mt-3 flex min-h-10 items-start gap-1.5 border-t pt-3 text-meta",
                    firstDuplicate !== undefined ? "text-warning" : "text-muted-foreground",
                )}
            >
                {firstDuplicate !== undefined ? (
                    <>
                        <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
                        <span>
                            {t.rich("duplicate", {
                                field: tField.has(`${firstDuplicate.field}.label`)
                                    ? tField(`${firstDuplicate.field}.label`)
                                    : firstDuplicate.field,
                                count: formatNumber(firstDuplicate.columns.length, locale),
                                bdi,
                            })}
                        </span>
                    </>
                ) : (
                    <span>{t("noDuplicates")}</span>
                )}
            </p>
        </aside>
    );
}

function ChecklistRow({ item, label }: { item: ChecklistItem; label: string }): React.JSX.Element {
    const t = useTranslations("ProductsImport.mapping.checklist");
    const done = item.column !== null;
    return (
        <li className="flex items-start gap-2.5">
            {done ? (
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
            ) : (
                <CircleDashed
                    className={cn(
                        "mt-0.5 size-4 shrink-0",
                        item.need === "recommended" ? "text-muted-foreground" : "text-warning",
                    )}
                    aria-hidden
                />
            )}
            <div className="flex min-w-0 flex-col">
                <span className="font-medium text-ui">
                    {label}
                    <span className="sr-only">{done ? t("srDone") : t("srMissing")}</span>
                </span>
                <span className="truncate text-muted-foreground text-meta">
                    {done
                        ? t.rich("fromColumn", { column: item.column ?? "", bdi: (c) => <bdi>{c}</bdi> })
                        : t(`need.${item.need}`)}
                </span>
            </div>
        </li>
    );
}

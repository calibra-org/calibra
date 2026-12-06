"use client";

import { toPersianDigits } from "@raayti/shared/digits";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";

import { PageHeader } from "#/components/PageHeader";
import type { StatusTone } from "#/components/StatusBadge";
import { Button, IconButton } from "#/components/ui/button";
import {
    DataGridCellCount,
    DataGridCellDate,
    DataGridCellEntity,
    DataGridCellStatus,
    TypeCircle,
} from "#/components/ui/data-grid/cells";
import { EmptyState } from "#/components/ui/empty-state";
import { Skeleton } from "#/components/ui/skeleton";
import { TableHead } from "#/components/ui/table";
import { Download, Plus, Trash2 } from "#/icons";
import { deleteExport, exportDownloadUrl, getExport, listExportHistory } from "#/lib/exports/api";
import type { ProductExportRow } from "#/lib/exports/types";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { useShopSlug } from "#/lib/shop/shop-context";

import { PRODUCT_FILE_INDICATOR } from "../import/file-indicator";

import { formatBytes } from "./format-bytes";

/**
 * Export history list. Per-row actions: download (when still within the 24h window),
 * delete-from-history (drops the file + row). Mirrors `ImportHistory` shape so the two pages
 * feel like siblings.
 *
 * Re-run isn't implemented as a button here yet — to re-run with the same filters, the operator
 * navigates back to `/products/export` (the wizard accepts a `?id=` deep-link to resume on an
 * in-flight job, but a "re-run with same filters" deep-link would need a separate query-string
 * carrier — tracked as follow-up debt).
 */
export function ExportHistory(): React.JSX.Element {
    const t = useTranslations("ProductsExport.history");
    const tDone = useTranslations("ProductsExport.done");
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const fmt = useCallback((n: number) => (locale === "fa" ? toPersianDigits(n) : String(n)), [locale]);

    const [rows, setRows] = useState<ProductExportRow[] | null>(null);
    const [loading, setLoading] = useState(true);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const { data } = await listExportHistory(locale, { limit: 50 });
            setRows(data);
        } finally {
            setLoading(false);
        }
    }, [locale]);

    useEffect(() => {
        void load();
    }, [load]);

    const handleDelete = useCallback(
        async (id: number) => {
            await deleteExport(id, locale, shop);
            await load();
        },
        [load, locale, shop],
    );

    return (
        <section className="flex flex-col gap-4">
            <PageHeader
                title={t("title")}
                subtitle={t("subtitle")}
                back={{ href: routes.products.list.generate(), label: t("backToProducts") }}
            />

            {loading ? (
                <div className="flex flex-col gap-3">
                    <Skeleton className="h-16 w-full" />
                    <Skeleton className="h-16 w-full" />
                </div>
            ) : rows === null || rows.length === 0 ? (
                <EmptyState
                    size="page"
                    illustration="files"
                    title={t("empty")}
                    description={t("emptyDescription")}
                    className="rounded-lg border border-border bg-card"
                    action={
                        /** The one place an empty state keeps a primary: nothing else on this page is primary (spec §5.1 (3)). */
                        <Button variant="primary" size="sm" render={<Link href={routes.products.export.generate() as never} />}>
                            <Plus aria-hidden />
                            {t("emptyCta")}
                        </Button>
                    }
                />
            ) : (
                <div className="overflow-x-auto rounded-lg border border-border bg-card">
                    <table className="w-full text-ui">
                        <thead>
                            <tr>
                                <TableHead scope="col">{t("col.file")}</TableHead>
                                <TableHead scope="col">{t("col.date")}</TableHead>
                                <TableHead scope="col">{t("col.status")}</TableHead>
                                <TableHead scope="col">{t("col.rows")}</TableHead>
                                <TableHead scope="col" className="pe-4 text-end">
                                    {t("col.actions")}
                                </TableHead>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row) => (
                                <tr
                                    key={row.id}
                                    className="h-14 border-border-subtle border-b transition-colors duration-150 last:border-b-0 hover:bg-accent hover:duration-0 [&>td>*]:align-middle"
                                >
                                    {/** The file over its size, as in the media list; the size column folds in. */}
                                    <td className="max-w-72 ps-4 pe-3">
                                        <DataGridCellEntity
                                            media={<TypeCircle indicator={PRODUCT_FILE_INDICATOR.csv} size="md" />}
                                            name={row.original_filename}
                                            href={routes.products.export.generate(undefined, { id: row.id })}
                                            secondary={formatBytes(row.file_size_bytes, fmt)}
                                        />
                                    </td>
                                    <td className="whitespace-nowrap px-3">
                                        <DataGridCellDate value={row.created_at} locale={locale} withTime />
                                    </td>
                                    <td className="px-3">
                                        <DataGridCellStatus tone={statusTone(row.status)}>
                                            {tDone(`headline.${row.status}`)}
                                        </DataGridCellStatus>
                                    </td>
                                    <td className="px-3">
                                        <DataGridCellCount value={row.processed_rows} locale={locale} emphasis={false} />
                                    </td>
                                    <td className="ps-3 pe-4">
                                        <div className="flex items-center justify-end gap-0.5">
                                            {row.is_downloadable ? (
                                                /**
                                                 * Click hands off to `getExport` to mint a fresh
                                                 * signed-URL token, then triggers a hidden `<a>`
                                                 * with the resulting URL. We don't keep tokens in
                                                 * memory between visits, so each download is a
                                                 * single round-trip.
                                                 */
                                                <IconButton
                                                    size="xs"
                                                    aria-label={t("col.download")}
                                                    onClick={async () => {
                                                        const response = await getExport(row.id, locale);
                                                        if (response.download_token === null) return;
                                                        const url = exportDownloadUrl(row.id, response.download_token);
                                                        const link = document.createElement("a");
                                                        link.href = url;
                                                        link.download = row.compressed
                                                            ? `${row.original_filename}.gz`
                                                            : row.original_filename;
                                                        document.body.appendChild(link);
                                                        link.click();
                                                        link.remove();
                                                    }}
                                                >
                                                    <Download aria-hidden />
                                                </IconButton>
                                            ) : null}
                                            <IconButton
                                                size="xs"
                                                tone="danger"
                                                aria-label={t("col.delete")}
                                                onClick={() => handleDelete(row.id)}
                                            >
                                                <Trash2 aria-hidden />
                                            </IconButton>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </section>
    );
}

/** One status, one tone (spec §6.7): a dot pill, never a filled badge. */
function statusTone(status: ProductExportRow["status"]): StatusTone {
    if (status === "completed") return "success";
    if (status === "completed_with_errors") return "warning";
    if (status === "failed") return "danger";
    return "info";
}

"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { classifyMediaType } from "#/components/media-library/types";
import { Button } from "#/components/ui/button";
import { Kbd } from "#/components/ui/kbd";
import { FileIcon, ListOrdered, X } from "#/icons";
import { formatNumber } from "#/lib/format";
import { mediaVariantUrl } from "#/lib/media-variants";
import type { AdminMedia } from "#/lib/types";
import { cn } from "#/lib/utils";

import type { MediaPickerMode } from "./selection-model";

/** How many thumbnails the tray shows before «+N» (the rest are one click away in the review). */
const TRAY_LIMIT = 8;

interface MediaPickerFooterProps {
    mode: MediaPickerMode;
    /** The selection's rows, in order (only those resolved so far). */
    selected: readonly AdminMedia[];
    /** How many ids are selected (rows still loading count too). */
    count: number;
    reviewing: boolean;
    /** Preselected rows are still loading: the confirm waits for them. */
    resolving: boolean;
    onReviewChange: (next: boolean) => void;
    onRemove: (id: number) => void;
    onCancel: () => void;
    onConfirm: () => void;
}

/**
 * The picker's sticky foot, one fixed height so nothing shifts as the choice changes:
 *
 * - **Multi mode:** «انتخاب‌شده‌ها (N)» (switches the grid to the selection, in order) and a tray of
 *   numbered thumbnails, each removable, then «+N».
 * - **Single mode:** the chosen file's thumbnail and name, and the keys (Enter picks, Space previews).
 * - «انصراف» (ghost) and the one primary «انتخاب» at the inline end (§6.9).
 */
export function MediaPickerFooter({
    mode,
    selected,
    count,
    reviewing,
    resolving,
    onReviewChange,
    onRemove,
    onCancel,
    onConfirm,
}: MediaPickerFooterProps) {
    const t = useTranslations("MediaPicker");
    const reasons = useTranslations("Common.reasons");
    const locale = useLocale() as Locale;
    const shown = selected.slice(0, TRAY_LIMIT);
    const rest = count - shown.length;
    return (
        <footer className="flex h-14 shrink-0 items-center gap-3 border-border border-t px-4">
            {mode === "multiple" ? (
                <>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className={cn("shrink-0", reviewing && "bg-selected hover:bg-selected")}
                        aria-pressed={reviewing}
                        disabledReason={count === 0 && !reviewing ? reasons("selectOne") : undefined}
                        onClick={() => onReviewChange(!reviewing)}
                    >
                        <ListOrdered aria-hidden="true" />
                        {t("selectedView", { count: formatNumber(count, locale) })}
                    </Button>
                    <ol
                        aria-label={t("trayLabel")}
                        className="hidden min-w-0 items-center gap-2 overflow-hidden pt-1.5 pe-1.5 sm:flex"
                    >
                        {shown.map((row, index) => (
                            <li key={row.id} className="shrink-0">
                                <TrayThumb
                                    row={row}
                                    order={formatNumber(index + 1, locale)}
                                    label={t("remove", { name: row.title ?? row.filename })}
                                    onRemove={() => onRemove(row.id)}
                                />
                            </li>
                        ))}
                        {rest > 0 ? (
                            <li className="shrink-0">
                                <button
                                    type="button"
                                    onClick={() => onReviewChange(true)}
                                    className="inline-flex h-8 min-w-8 items-center justify-center rounded-md bg-muted px-1.5 font-semibold text-micro text-muted-foreground tabular-nums outline-none hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid"
                                >
                                    <bdi dir="ltr">{t("more", { count: formatNumber(rest, locale) })}</bdi>
                                </button>
                            </li>
                        ) : null}
                    </ol>
                </>
            ) : (
                <SingleSummary row={selected[0] ?? null} />
            )}

            <div className="ms-auto flex shrink-0 items-center gap-2">
                <Button type="button" variant="ghost" onClick={onCancel}>
                    {t("buttons.cancel")}
                </Button>
                <Button
                    variant="primary"
                    type="button"
                    onClick={onConfirm}
                    disabledReason={count === 0 ? reasons("selectOne") : undefined}
                    isLoading={resolving}
                >
                    {t("buttons.select")}
                </Button>
            </div>
        </footer>
    );
}

function SingleSummary({ row }: { row: AdminMedia | null }) {
    const t = useTranslations("MediaPicker");
    if (row === null) {
        return (
            <div className="flex min-w-0 items-center gap-3 text-meta text-muted-foreground">
                <span className="truncate">{t("footer.empty")}</span>
                <span className="hidden items-center gap-1.5 lg:flex">
                    <Kbd keys="Enter" size="sm" />
                    {t("keysPick")}
                    <span aria-hidden="true" className="mx-1 h-3 w-px bg-border" />
                    <Kbd keys="Space" size="sm" />
                    {t("keysPreview")}
                </span>
            </div>
        );
    }
    return (
        <div className="flex min-w-0 items-center gap-2">
            <Thumb row={row} />
            <bdi className="min-w-0 truncate text-ui">{row.title ?? row.filename}</bdi>
        </div>
    );
}

function Thumb({ row }: { row: AdminMedia }) {
    return (
        <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-md border border-border bg-inset">
            {classifyMediaType(row.mime) === "image" ? (
                // oxlint-disable-next-line nextjs/no-img-element -- object-storage thumbnail; next/image has no loader for the media bucket
                <img src={mediaVariantUrl(row, "thumbnail")} alt="" className="size-full object-cover" />
            ) : (
                <FileIcon className="size-4 text-muted-foreground" aria-hidden="true" />
            )}
        </span>
    );
}

interface TrayThumbProps {
    row: AdminMedia;
    /** The localized 1-based order. */
    order: string;
    label: string;
    onRemove: () => void;
}

/** One file in the tray: its thumbnail and order; hover or focus shows the × that removes it. */
function TrayThumb({ row, order, label, onRemove }: TrayThumbProps) {
    return (
        <button
            type="button"
            onClick={onRemove}
            aria-label={label}
            title={label}
            className="group/thumb relative block rounded-md outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid"
        >
            <Thumb row={row} />
            <span
                aria-hidden="true"
                className="absolute -end-1 -top-1 grid h-4 min-w-4 place-items-center rounded-sm bg-primary px-0.5 font-semibold text-micro text-primary-foreground tabular-nums leading-none group-focus-visible/thumb:hidden group-hover/thumb:hidden"
            >
                {order}
            </span>
            <span
                aria-hidden="true"
                className="absolute inset-0 hidden place-items-center rounded-md bg-foreground/60 text-background group-focus-visible/thumb:grid group-hover/thumb:grid"
            >
                <X className="size-4" />
            </span>
        </button>
    );
}

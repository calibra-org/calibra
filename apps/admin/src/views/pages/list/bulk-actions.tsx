"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ComponentType, useState } from "react";

import { useEditingLocale } from "#/components/localized";
import { Button } from "#/components/ui/button";
import { DataTableBulkBar } from "#/components/ui/data-grid";
import { toast } from "#/components/ui/toast";
import { ArchiveRestore, CopyPlus, Eye, EyeOff, Trash2 } from "#/icons";
import { formatNumber } from "#/lib/format";
import { runWithToast } from "#/lib/mutation-toast";
import {
    blockedForDelete,
    bulkActionsForTab,
    bulkTone,
    type PageBulkAction,
    type SkipGroup,
    summarizeBulk,
} from "#/lib/pages/bulk";
import { groupReferences, pageTitle } from "#/lib/pages/page-helpers";
import {
    type AdminPageBulkResult,
    type AdminPageSummary,
    type PageReference,
    type PageTab,
    useBulkPages,
    useManyPageReferences,
} from "#/lib/queries/pages";
import { PageConfirmShell, ReferencesNotice } from "#/views/pages/shared/page-dialogs";
import { useGroupName } from "#/views/pages/shared/page-references";

const ICONS: Record<PageBulkAction, ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" }>> = {
    trash: Trash2,
    restore: ArchiveRestore,
    hide: EyeOff,
    show: Eye,
    delete: Trash2,
    duplicate: CopyPlus,
};

const BAR_BUTTON = "h-7 gap-1.5 px-2 text-background hover:bg-background/10 hover:text-background";
const BAR_DANGER = "h-7 gap-1.5 px-2 text-inverse-danger hover:bg-danger-solid hover:text-danger-foreground";

interface PageBulkActionsProps {
    selectedIds: ReadonlySet<string>;
    /** Replaces the selection (skipped pages stay selected after a partial run). */
    onSelect: (next: ReadonlySet<string>) => void;
    onClear: () => void;
    tab: PageTab;
    /** A selected page's row, when it was seen on any page of the list (titles in the dialogs). */
    pageOf: (id: number) => AdminPageSummary | undefined;
}

/**
 * The Pages list's bulk bar. The trash tab offers Restore + Delete permanently; the other tabs Move
 * to trash, the visibility flips that apply there, and Duplicate (publishing stays in the Composer).
 * Trash and delete confirm first and list the pages other places link to; the answer is per page,
 * so one toast reports what was done and why the rest was skipped, and skipped pages stay selected.
 */
export function PageBulkActions({ selectedIds, onSelect, onClear, tab, pageOf }: PageBulkActionsProps) {
    const t = useTranslations("Pages.bulk");
    const locale = useLocale() as Locale;
    const ids = Array.from(selectedIds, Number).filter((id) => Number.isSafeInteger(id) && id > 0);
    const bulk = useBulkPages();
    const describeSkip = useSkipReason();
    const [confirming, setConfirming] = useState<"trash" | "delete" | null>(null);

    const report = (action: PageBulkAction, result: AdminPageBulkResult) => {
        const summary = summarizeBulk(result.results);
        const description = summary.skipped
            .map((group) => t("skipped", { count: group.ids.length, reason: describeSkip(group) }))
            .join(" · ");
        toast.add({
            title: summary.done > 0 ? t(`done.${action}`, { count: summary.done }) : t("nothingDone"),
            description: description === "" ? undefined : description,
            timeout: summary.skippedCount === 0 ? 3000 : 6000,
            data: { tone: bulkTone(summary) },
        });
        const skipped = new Set(summary.skipped.flatMap((group) => group.ids.map(String)));
        if (skipped.size === 0) onClear();
        else onSelect(skipped);
    };

    /** Runs the action; rejects when the request failed, so a confirm dialog stays open. */
    const run = async (action: PageBulkAction, rethrow = false) => {
        const result = await runWithToast(() => bulk.mutateAsync({ action, ids }), { error: t("failed") }, { rethrow });
        if (result !== undefined) report(action, result);
    };

    const actions = bulkActionsForTab(tab);
    return (
        <>
            <DataTableBulkBar
                selectedCount={selectedIds.size}
                onClear={onClear}
                clearLabel={t("clear")}
                label={(count) => t("selectedCount", { count: formatNumber(count, locale) })}
            >
                {actions.map((action) => {
                    const Icon = ICONS[action];
                    const destructive = action === "trash" || action === "delete";
                    return (
                        <Button
                            key={action}
                            type="button"
                            variant="ghost"
                            size="sm"
                            className={destructive ? BAR_DANGER : BAR_BUTTON}
                            disabled={bulk.isPending}
                            data-testid={`pages-bulk-${action}`}
                            onClick={() => {
                                if (action === "trash" || action === "delete") setConfirming(action);
                                else void run(action);
                            }}
                        >
                            <Icon className="size-3.5" aria-hidden="true" />
                            {t(`actions.${action}`)}
                        </Button>
                    );
                })}
            </DataTableBulkBar>

            <BulkTrashDialog
                open={confirming === "trash"}
                onOpenChange={(open) => !open && setConfirming(null)}
                ids={ids}
                onConfirm={() => run("trash", true)}
            />
            <BulkDeleteDialog
                open={confirming === "delete"}
                onOpenChange={(open) => !open && setConfirming(null)}
                ids={ids}
                pageOf={pageOf}
                onConfirm={() => run("delete", true)}
            />
        </>
    );
}

/** Names why a group of pages was skipped; a link from one single place names that place. */
function useSkipReason(): (group: SkipGroup) => string {
    const t = useTranslations("Pages.bulk.reasons");
    const nameOf = useGroupName();
    return (group) => {
        if (group.reason !== "linked") return t(group.reason);
        const places = groupReferences(group.references);
        return places.length === 1 ? t("linkedFrom", { place: nameOf(places[0]!) }) : t("linked");
    };
}

function BulkTrashDialog({
    open,
    onOpenChange,
    ids,
    onConfirm,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    ids: number[];
    onConfirm: () => Promise<unknown>;
}) {
    const t = useTranslations("Pages.bulk");
    const tc = useTranslations("Common");
    const { references, isLoading } = useManyPageReferences(ids, open);
    const linked = ids.filter((id) => (references.get(id)?.length ?? 0) > 0).length;
    return (
        <PageConfirmShell
            open={open}
            onOpenChange={onOpenChange}
            title={t("trashTitle", { count: ids.length })}
            description={t("trashBody")}
            confirmLabel={t("actions.trash")}
            cancelLabel={tc("cancel")}
            tone="warning"
            onConfirm={onConfirm}
        >
            {isLoading ? <p className="text-muted-foreground text-ui">{t("checking")}</p> : null}
            {!isLoading && linked > 0 ? (
                <ReferencesNotice tone="warning">{t("trashLinked", { count: linked })}</ReferencesNotice>
            ) : null}
        </PageConfirmShell>
    );
}

/**
 * "Delete permanently" for the selection. It checks every page's references first and lists the
 * pages that would be skipped with the places that still link to them, and how to fix it. The confirm
 * sends every id (the API re-checks and skips the linked ones, so a link added meanwhile is still
 * reported); when every page is blocked it is disabled.
 */
function BulkDeleteDialog({
    open,
    onOpenChange,
    ids,
    pageOf,
    onConfirm,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    ids: number[];
    pageOf: (id: number) => AdminPageSummary | undefined;
    onConfirm: () => Promise<unknown>;
}) {
    const t = useTranslations("Pages.bulk");
    const tc = useTranslations("Common");
    const locale = useLocale() as Locale;
    const { mainLocale } = useEditingLocale();
    const nameOf = useGroupName();
    const { references, isLoading } = useManyPageReferences(ids, open);
    const blocked = isLoading ? new Map<number, PageReference[]>() : blockedForDelete(ids, references);
    const deletable = ids.length - blocked.size;
    const separator = locale === "fa" ? "، " : ", ";
    return (
        <PageConfirmShell
            open={open}
            onOpenChange={onOpenChange}
            title={t("deleteTitle", { count: ids.length })}
            description={t("deleteBody")}
            confirmLabel={blocked.size > 0 ? t("deleteSome", { count: deletable }) : t("actions.delete")}
            cancelLabel={tc("cancel")}
            tone="danger"
            confirmReason={isLoading ? t("checking") : deletable === 0 ? t("deleteAllBlocked") : undefined}
            onConfirm={onConfirm}
        >
            {isLoading ? <p className="text-muted-foreground text-ui">{t("checking")}</p> : null}
            {blocked.size > 0 ? (
                <div className="flex flex-col gap-2" data-testid="pages-bulk-blocked">
                    <ReferencesNotice tone="danger">
                        {deletable === 0 ? t("deleteAllBlocked") : t("deleteBlocked", { count: blocked.size })}
                    </ReferencesNotice>
                    <ul className="flex max-h-48 flex-col divide-y divide-border overflow-y-auto rounded-md border border-border">
                        {[...blocked].map(([id, refs]) => {
                            const row = pageOf(id);
                            const title = row ? pageTitle(row.title, mainLocale) : `#${id}`;
                            const places = groupReferences(refs).map(nameOf).join(separator);
                            return (
                                <li key={id} className="flex flex-col gap-0.5 px-3 py-2">
                                    <span className="truncate font-medium text-ui" title={title}>
                                        <bdi>{title}</bdi>
                                    </span>
                                    <span className="truncate text-muted-foreground text-meta" title={places}>
                                        {t("linkedFrom", { places })}
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                    <p className="text-muted-foreground text-meta">{t("deleteFix")}</p>
                </div>
            ) : null}
        </PageConfirmShell>
    );
}

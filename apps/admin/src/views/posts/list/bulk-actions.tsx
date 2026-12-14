"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ComponentType, useState } from "react";

import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import { DataTableBulkBar } from "#/components/ui/data-grid";
import { toast } from "#/components/ui/toast";
import { ArchiveRestore, Eye, EyeOff, FolderPlus, Tag, Trash2 } from "#/icons";
import { formatNumber } from "#/lib/format";
import { runWithToast } from "#/lib/mutation-toast";
import { bulkActionsForTab, bulkTone, type PostBulkAction, summarizeBulk } from "#/lib/posts/bulk";
import { type AdminPostBulk, type AdminPostBulkResult, type PostTab, useBulkPosts } from "#/lib/queries/posts";
import { useCan } from "#/lib/shop/shop-context";

import { BulkTaxonomyDialog, type BulkTaxonomyKind } from "./bulk-taxonomy-dialog";

const ICONS: Record<PostBulkAction, ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" }>> = {
    publish: Eye,
    unpublish: EyeOff,
    add_category: FolderPlus,
    add_tag: Tag,
    trash: Trash2,
    restore: ArchiveRestore,
    delete: Trash2,
};

const BAR_BUTTON = "h-7 gap-1.5 px-2 text-background hover:bg-background/10 hover:text-background";
const BAR_DANGER = "h-7 gap-1.5 px-2 text-inverse-danger hover:bg-danger-solid hover:text-danger-foreground";

/** Actions that confirm first: they change what shoppers see, or cannot be undone. */
type ConfirmedAction = "publish" | "trash" | "delete";

interface PostBulkActionsProps {
    selectedIds: ReadonlySet<string>;
    /** Replaces the selection (skipped posts stay selected after a partial run). */
    onSelect: (next: ReadonlySet<string>) => void;
    onClear: () => void;
    tab: PostTab;
}

/**
 * The Posts list's bulk bar (blog spec §5.2). The trash tab offers Restore + Delete permanently;
 * the other tabs Publish / Unpublish where they can change something (admins and owners only),
 * Add category, Add tag and Move to trash. Publish, trash and delete confirm first; the taxonomy
 * actions pick their category or tag in a dialog. The answer is per post, so one toast reports what
 * was done and why the rest was skipped (a staff member's live posts need an admin), and skipped
 * posts stay selected.
 */
export function PostBulkActions({ selectedIds, onSelect, onClear, tab }: PostBulkActionsProps) {
    const t = useTranslations("Posts.bulk");
    const tc = useTranslations("Common");
    const locale = useLocale() as Locale;
    const canPublish = useCan("posts.publish");
    const ids = Array.from(selectedIds, Number).filter((id) => Number.isSafeInteger(id) && id > 0);
    const bulk = useBulkPosts();
    const [confirming, setConfirming] = useState<ConfirmedAction | null>(null);
    const [picking, setPicking] = useState<BulkTaxonomyKind | null>(null);

    const report = (action: PostBulkAction, result: AdminPostBulkResult) => {
        const summary = summarizeBulk(result.results);
        const description = summary.skipped
            .map((group) => t("skipped", { count: group.ids.length, reason: t(`reasons.${group.reason}`) }))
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
    const run = async (body: AdminPostBulk, rethrow = false) => {
        const result = await runWithToast(() => bulk.mutateAsync(body), { error: t("failed") }, { rethrow });
        if (result !== undefined) report(body.action, result);
    };

    const start = (action: PostBulkAction) => {
        if (action === "publish" || action === "trash" || action === "delete") setConfirming(action);
        else if (action === "add_category") setPicking("category");
        else if (action === "add_tag") setPicking("tag");
        else void run({ action, ids });
    };

    const confirmCopy: Record<ConfirmedAction, { title: string; body: string; tone: "default" | "warning" | "danger" }> = {
        publish: { title: t("publishTitle", { count: ids.length }), body: t("publishBody"), tone: "default" },
        trash: { title: t("trashTitle", { count: ids.length }), body: t("trashBody"), tone: "warning" },
        delete: { title: t("deleteTitle", { count: ids.length }), body: t("deleteBody"), tone: "danger" },
    };

    return (
        <>
            <DataTableBulkBar
                selectedCount={selectedIds.size}
                onClear={onClear}
                clearLabel={t("clear")}
                label={(count) => t("selectedCount", { count: formatNumber(count, locale) })}
            >
                {bulkActionsForTab(tab, canPublish).map((action) => {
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
                            data-testid={`posts-bulk-${action}`}
                            onClick={() => start(action)}
                        >
                            <Icon className="size-3.5" aria-hidden="true" />
                            {t(`actions.${action}`)}
                        </Button>
                    );
                })}
            </DataTableBulkBar>

            {(["publish", "trash", "delete"] as const).map((action) => (
                <ConfirmDialog
                    key={action}
                    open={confirming === action}
                    onOpenChange={(open) => !open && setConfirming(null)}
                    title={confirmCopy[action].title}
                    description={confirmCopy[action].body}
                    confirmLabel={t(`actions.${action}`)}
                    cancelLabel={tc("cancel")}
                    tone={confirmCopy[action].tone}
                    onConfirm={() => run({ action, ids }, true)}
                />
            ))}
            <OverlayTarget target={picking}>
                {(kind, { open }) => (
                    <BulkTaxonomyDialog
                        kind={kind}
                        open={open}
                        onOpenChange={(next) => !next && setPicking(null)}
                        count={ids.length}
                        onApply={(id) =>
                            run(
                                kind === "tag"
                                    ? { action: "add_tag", ids, tag_id: id }
                                    : { action: "add_category", ids, category_id: id },
                                true,
                            )
                        }
                    />
                )}
            </OverlayTarget>
        </>
    );
}

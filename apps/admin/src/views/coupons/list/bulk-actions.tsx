"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import { DataTableBulkBar } from "#/components/ui/data-grid/data-table-bulk-bar";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "#/components/ui/dialog";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { Input } from "#/components/ui/input";
import { Calendar, CircleSlash, CopyPlus, Power, Trash2 } from "#/icons";
import { splitBatchOutcome } from "#/lib/bulk/batch-outcome";
import { runWithToast, toastBatchResult } from "#/lib/mutation-toast";
import { type BulkCouponPayload, type BulkCouponResult, useBulkUpdateCoupons } from "#/lib/queries/coupons";
import { IsoDateField } from "#/views/coupons/shared/iso-date-field";

import { BulkDuplicateDialog } from "./bulk-duplicate-dialog";

interface BulkActionsProps {
    selectedIds: ReadonlySet<string>;
    onClear: () => void;
    /** When `tab === "trashed"` we only show Restore + Final delete. */
    tab: string;
    t: (key: string, values?: Record<string, string | number>) => string;
}

/**
 * Bulk action bar for the coupons list. Renders different action sets based on the active tab:
 * on the trashed tab only restore + final-delete are exposed; everywhere else the operator sees
 * status toggles, expiry adjustments, duplication, and soft-delete. Each action calls
 * `POST /admin/coupons/batch` with the appropriate triplet.
 */
export function CouponBulkActions({ selectedIds, onClear, tab, t }: BulkActionsProps) {
    const reasons = useTranslations("Common.reasons");
    const ids = Array.from(selectedIds, (raw) => Number(raw)).filter((n) => Number.isFinite(n));
    const bulk = useBulkUpdateCoupons();

    const [expiryOpen, setExpiryOpen] = useState(false);
    const [expiryDate, setExpiryDate] = useState("");
    const [deleteOpen, setDeleteOpen] = useState(false);
    const [trashOpen, setTrashOpen] = useState(false);
    const [confirmText, setConfirmText] = useState("");
    const [duplicateOpen, setDuplicateOpen] = useState(false);

    if (selectedIds.size === 0) return null;

    /**
     * Sends one batch call and reports it. The endpoint skips rows it can't touch (missing or
     * trashed) with a 200, so the outcome is read from the id list it returns, not the status.
     * Resolves `true` when at least one coupon was changed; rejects only when `rethrow` is set.
     */
    const runBulk = async (
        body: BulkCouponPayload,
        pick: (result: BulkCouponResult) => number[],
        copy: { success: (count: number) => string; error: string },
        rethrow = false,
    ): Promise<boolean> => {
        const result = await runWithToast(() => bulk.mutateAsync(body), { error: copy.error }, { rethrow });
        if (result === undefined) return false;
        const applied = toastBatchResult(splitBatchOutcome(ids, pick(result)), {
            success: copy.success,
            partial: (done, failed) => t("bulk.partial", { done, failed }),
            error: copy.error,
        });
        if (!applied && rethrow) throw new Error("bulk coupon action applied to no rows");
        return applied;
    };

    const setStatus = async (status: "active" | "disabled") => {
        const applied = await runBulk(
            { update: ids.map((id) => ({ id, status })) },
            (r) => r.updated,
            status === "active"
                ? { success: (count) => t("bulk.activated", { count }), error: t("bulk.statusFailed") }
                : { success: (count) => t("bulk.disabled", { count }), error: t("bulk.statusFailed") },
        );
        if (applied) onClear();
    };

    const applyExpiry = async () => {
        const iso = expiryDate === "" ? null : `${expiryDate}T23:59:59.999Z`;
        const applied = await runBulk({ update: ids.map((id) => ({ id, expires_at: iso })) }, (r) => r.updated, {
            success: (count) => t("bulk.expiryUpdated", { count }),
            error: t("bulk.expiryFailed"),
        });
        if (!applied) return;
        setExpiryOpen(false);
        setExpiryDate("");
        onClear();
    };

    const softDelete = async () => {
        await runBulk(
            { delete: ids },
            (r) => r.deleted,
            { success: (count) => t("bulk.deleted", { count }), error: t("bulk.deleteFailed") },
            true,
        );
        onClear();
    };

    const submitFinalDelete = async () => {
        if (confirmText !== t("bulk.confirmDeleteKeyword")) return;
        /** Final delete uses the same backend route as soft-delete; the controller will mark them deleted_at.
         * A "really delete" SQL truncate is intentionally not exposed — operators recover via restore. */
        const applied = await runBulk({ delete: ids }, (r) => r.deleted, {
            success: (count) => t("bulk.deleted", { count }),
            error: t("bulk.deleteFailed"),
        });
        if (!applied) return;
        setDeleteOpen(false);
        setConfirmText("");
        onClear();
    };

    const restore = async () => {
        const applied = await runBulk({ update: ids.map((id) => ({ id, status: "disabled" as const })) }, (r) => r.updated, {
            success: (count) => t("bulk.restored", { count }),
            error: t("bulk.restoreFailed"),
        });
        if (applied) onClear();
    };

    if (tab === "trashed") {
        return (
            <DataTableBulkBar
                selectedCount={selectedIds.size}
                onClear={onClear}
                label={(count) => t("bulk.selectedCount", { count })}
                clearLabel={t("bulk.clear")}
            >
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-background hover:bg-background/10 hover:text-background"
                    onClick={restore}
                    disabled={bulk.isPending}
                >
                    <Power className="me-2 size-3.5" aria-hidden="true" />
                    {t("bulk.restore")}
                </Button>
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-background hover:bg-background/10 hover:text-background"
                    onClick={() => setDeleteOpen(true)}
                    disabled={bulk.isPending}
                >
                    <Trash2 className="me-2 size-3.5" aria-hidden="true" />
                    {t("bulk.finalDelete")}
                </Button>

                <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
                    <DialogContent>
                        <DialogHeader>
                            <DialogTitle>{t("bulk.confirmFinalDeleteTitle")}</DialogTitle>
                            <DialogDescription>
                                {t("bulk.confirmFinalDeleteBody", {
                                    count: selectedIds.size,
                                    keyword: t("bulk.confirmDeleteKeyword"),
                                })}
                            </DialogDescription>
                        </DialogHeader>
                        <Input
                            autoFocus
                            value={confirmText}
                            onChange={(e) => setConfirmText(e.target.value)}
                            placeholder={t("bulk.confirmDeleteKeyword")}
                        />
                        <DialogFooter>
                            <Button variant="outline" onClick={() => setDeleteOpen(false)}>
                                {t("bulk.cancel")}
                            </Button>
                            <Button
                                variant="destructive"
                                onClick={submitFinalDelete}
                                isLoading={bulk.isPending}
                                disabledReason={
                                    confirmText === t("bulk.confirmDeleteKeyword")
                                        ? undefined
                                        : reasons("typeWord", { word: t("bulk.confirmDeleteKeyword") })
                                }
                            >
                                {t("bulk.finalDelete")}
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            </DataTableBulkBar>
        );
    }

    return (
        <>
            <DataTableBulkBar
                selectedCount={selectedIds.size}
                onClear={onClear}
                label={(count) => t("bulk.selectedCount", { count })}
                clearLabel={t("bulk.clear")}
            >
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-background hover:bg-background/10 hover:text-background"
                    onClick={() => setStatus("active")}
                    disabled={bulk.isPending}
                >
                    <Power className="me-2 size-3.5" aria-hidden="true" />
                    {t("bulk.activate")}
                </Button>
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-background hover:bg-background/10 hover:text-background"
                    onClick={() => setStatus("disabled")}
                    disabled={bulk.isPending}
                >
                    <CircleSlash className="me-2 size-3.5" aria-hidden="true" />
                    {t("bulk.disable")}
                </Button>
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-background hover:bg-background/10 hover:text-background"
                    onClick={() => setExpiryOpen(true)}
                    disabled={bulk.isPending}
                >
                    <Calendar className="me-2 size-3.5" aria-hidden="true" />
                    {t("bulk.setExpiry")}
                </Button>
                <DropdownMenu>
                    <DropdownMenuTrigger
                        render={(props) => (
                            <Button
                                {...props}
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="text-background hover:bg-background/10 hover:text-background"
                            >
                                …
                            </Button>
                        )}
                    />
                    <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => setTrashOpen(true)} disabled={bulk.isPending}>
                            <Trash2 className="me-2 size-3.5" aria-hidden="true" />
                            {t("bulk.delete")}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => setDuplicateOpen(true)} disabled={bulk.isPending}>
                            <CopyPlus className="me-2 size-3.5" aria-hidden="true" />
                            {t("bulk.duplicate")}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </DataTableBulkBar>

            <ConfirmDialog
                open={trashOpen}
                onOpenChange={setTrashOpen}
                title={t("bulk.confirmTrashTitle")}
                description={t("bulk.confirmTrashBody", { count: selectedIds.size })}
                confirmLabel={t("bulk.delete")}
                cancelLabel={t("bulk.cancel")}
                tone="danger"
                onConfirm={softDelete}
            />

            <BulkDuplicateDialog open={duplicateOpen} onOpenChange={setDuplicateOpen} ids={ids} onDone={onClear} t={t} />

            <Dialog open={expiryOpen} onOpenChange={setExpiryOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{t("bulk.setExpiry")}</DialogTitle>
                        <DialogDescription>{t("bulk.setExpiryHint", { count: selectedIds.size })}</DialogDescription>
                    </DialogHeader>
                    <IsoDateField label={t("bulk.expiryDate")} value={expiryDate} onChange={setExpiryDate} />
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setExpiryOpen(false)}>
                            {t("bulk.cancel")}
                        </Button>
                        <Button
                            variant="primary"
                            onClick={applyExpiry}
                            isLoading={bulk.isPending}
                            disabledReason={expiryDate === "" ? reasons("dateRequired") : undefined}
                        >
                            {t("bulk.apply")}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}

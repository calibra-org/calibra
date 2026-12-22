"use client";

import { OverlayTarget } from "@raayti/panel-kit";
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
import { Tag, Trash2, UserCheck, UserX } from "#/icons";
import { parseTagInput } from "#/lib/customer-tags";
import { runWithToast, toastBatchResult } from "#/lib/mutation-toast";
import { useBulkCustomerStatus, useBulkCustomerTags, useBulkDeleteCustomers } from "#/lib/queries/customers";

interface BulkActionsProps {
    selectedIds: ReadonlySet<string>;
    onClear: () => void;
    t: (key: string, values?: Record<string, string | number>) => string;
}

export function CustomerBulkActions({ selectedIds, onClear, t }: BulkActionsProps) {
    const [tagDialogMode, setTagDialogMode] = useState<"add" | "remove" | null>(null);
    const [tagInput, setTagInput] = useState("");
    const [deleteOpen, setDeleteOpen] = useState(false);
    const statusMutation = useBulkCustomerStatus();
    const tagsMutation = useBulkCustomerTags();
    const deleteMutation = useBulkDeleteCustomers();
    const ids = Array.from(selectedIds, (raw) => Number(raw)).filter((n) => Number.isFinite(n));
    const busy = statusMutation.isPending || tagsMutation.isPending || deleteMutation.isPending;

    if (selectedIds.size === 0) return null;

    const partial = (done: number, failed: number) => t("bulk.partial", { done, failed });

    const submitTags = async () => {
        const tags = parseTagInput(tagInput);
        if (tags.length === 0 || tagDialogMode === null) return;
        const result = await runWithToast(() => tagsMutation.mutateAsync({ ids, mode: tagDialogMode, tags }), {
            error: t("bulk.tagsFailed"),
        });
        if (result === undefined) return;
        const anySucceeded = toastBatchResult(result, {
            success: (count) => t("bulk.tagsDone", { count }),
            partial,
            error: t("bulk.tagsFailed"),
        });
        if (!anySucceeded) return;
        setTagDialogMode(null);
        setTagInput("");
        onClear();
    };

    const submitStatus = async (status: "active" | "suspended") => {
        const result = await statusMutation.mutateAsync({ ids, status });
        const anySucceeded = toastBatchResult(result, {
            success: (count) => t(status === "active" ? "bulk.activated" : "bulk.suspended", { count }),
            partial,
            error: t("bulk.statusFailed"),
        });
        if (anySucceeded) onClear();
    };

    const submitDelete = async () => {
        await runWithToast(
            () => deleteMutation.mutateAsync(ids),
            { success: t("bulk.deleted", { count: ids.length }), error: t("bulk.deleteFailed") },
            { rethrow: true },
        );
        onClear();
    };

    return (
        <>
            <DataTableBulkBar
                selectedCount={selectedIds.size}
                onClear={onClear}
                label={(count) => t("bulk.selectedCount", { count })}
                clearLabel={t("bulk.clear")}
            >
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
                                <Tag className="me-2 size-3.5" aria-hidden="true" />
                                {t("bulk.tags")}
                            </Button>
                        )}
                    />
                    <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => setTagDialogMode("add")}>{t("bulk.addTag")}</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setTagDialogMode("remove")}>{t("bulk.removeTag")}</DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-background hover:bg-background/10 hover:text-background"
                    onClick={() => submitStatus("suspended")}
                    disabled={busy}
                >
                    <UserX className="me-2 size-3.5" aria-hidden="true" />
                    {t("bulk.suspend")}
                </Button>
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-background hover:bg-background/10 hover:text-background"
                    onClick={() => submitStatus("active")}
                    disabled={busy}
                >
                    <UserCheck className="me-2 size-3.5" aria-hidden="true" />
                    {t("bulk.activate")}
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
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => setDeleteOpen(true)} variant="danger">
                            <Trash2 className="me-2 size-3.5" aria-hidden="true" />
                            {t("bulk.delete")}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </DataTableBulkBar>

            <OverlayTarget target={tagDialogMode}>
                {(mode, { open }) => (
                    <Dialog open={open} onOpenChange={(next) => !next && setTagDialogMode(null)}>
                        <DialogContent>
                            <DialogHeader>
                                <DialogTitle>{mode === "add" ? t("bulk.addTag") : t("bulk.removeTag")}</DialogTitle>
                                <DialogDescription>{t("bulk.tagDialogHint")}</DialogDescription>
                            </DialogHeader>
                            <Input
                                autoFocus
                                value={tagInput}
                                onChange={(e) => setTagInput(e.target.value)}
                                placeholder="vip, b2b, wholesale"
                                dir="auto"
                            />
                            <DialogFooter>
                                <Button variant="outline" onClick={() => setTagDialogMode(null)}>
                                    {t("bulk.cancel")}
                                </Button>
                                <Button
                                    variant="primary"
                                    onClick={submitTags}
                                    disabledReason={parseTagInput(tagInput).length === 0 ? t("bulk.tagRequired") : undefined}
                                    isLoading={tagsMutation.isPending}
                                >
                                    {t("bulk.apply")}
                                </Button>
                            </DialogFooter>
                        </DialogContent>
                    </Dialog>
                )}
            </OverlayTarget>

            <ConfirmDialog
                open={deleteOpen}
                onOpenChange={setDeleteOpen}
                title={t("bulk.confirmDeleteTitle")}
                description={t("bulk.confirmDeleteBody", { count: selectedIds.size })}
                confirmLabel={t("bulk.delete")}
                cancelLabel={t("bulk.cancel")}
                tone="danger"
                onConfirm={submitDelete}
            />
        </>
    );
}

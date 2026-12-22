"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { CategoryField } from "#/components/business/taxonomy-field";
import { Button } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { Label } from "#/components/ui/label";
import { RadioCard, RadioGroup } from "#/components/ui/radio-group";
import { toast } from "#/components/ui/toast";
import { type BulkCategoryMode, useBulkSetProductCategories } from "#/lib/products/mutations";

interface BulkCategoryDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    ids: number[];
    /** Fired after a successful apply so the bar can clear the selection. */
    onApplied: () => void;
}

/**
 * Bulk "Change category" dialog: pick one or more categories, choose whether they are added to each
 * product's existing set or replace it, then apply through one `products/batch` call.
 */
export function BulkCategoryDialog({ open, onOpenChange, ids, onApplied }: BulkCategoryDialogProps) {
    const t = useTranslations("Products.list.bulkCategory");
    const failT = useTranslations("Products.list");
    const [categoryIds, setCategoryIds] = useState<number[]>([]);
    const [mode, setMode] = useState<BulkCategoryMode>("add");
    const mutation = useBulkSetProductCategories();

    const close = (next: boolean) => {
        onOpenChange(next);
        if (!next) {
            setCategoryIds([]);
            setMode("add");
        }
    };

    const apply = async () => {
        try {
            await mutation.mutateAsync({ ids, categoryIds, mode });
            toast.add({ title: t("success", { count: ids.length }), timeout: 3000, data: { tone: "success" } });
            close(false);
            onApplied();
        } catch {
            toast.add({ title: failT("bulkFailed"), timeout: 4000, data: { tone: "error" } });
        }
    };

    /** Replace with an empty set would silently strip every category — require at least one pick. */

    return (
        <Dialog
            open={open}
            onOpenChange={close}
            title={t("title")}
            description={t("description", { count: ids.length })}
            footer={
                <>
                    <Button variant="outline" onClick={() => close(false)}>
                        {t("cancel")}
                    </Button>
                    <Button
                        variant="primary"
                        onClick={apply}
                        disabledReason={categoryIds.length === 0 ? t("categoryRequired") : undefined}
                        isLoading={mutation.isPending}
                    >
                        {t("apply")}
                    </Button>
                </>
            }
        >
            <div className="grid gap-5">
                <CategoryField
                    label={t("pickerLabel")}
                    value={categoryIds}
                    onChange={setCategoryIds}
                    addLabel={t("pickerPlaceholder")}
                    emptyHint={null}
                    linkToSheet={false}
                />
                <div className="grid gap-2">
                    <Label>{t("modeLabel")}</Label>
                    <RadioGroup
                        value={mode}
                        onValueChange={(value) => setMode(value as BulkCategoryMode)}
                        aria-label={t("modeLabel")}
                        className="grid gap-2"
                    >
                        <RadioCard value="add">
                            <span className="grid gap-0.5">
                                <span className="font-medium text-ui">{t("modeAdd")}</span>
                                <span className="text-muted-foreground text-meta">{t("modeAddHint")}</span>
                            </span>
                        </RadioCard>
                        <RadioCard value="replace">
                            <span className="grid gap-0.5">
                                <span className="font-medium text-ui">{t("modeReplace")}</span>
                                <span className="text-muted-foreground text-meta">{t("modeReplaceHint")}</span>
                            </span>
                        </RadioCard>
                    </RadioGroup>
                </div>
            </div>
        </Dialog>
    );
}

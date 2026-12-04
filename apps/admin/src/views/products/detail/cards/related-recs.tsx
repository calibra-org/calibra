"use client";

import { useTranslations } from "next-intl";
import { useCallback } from "react";

import type { PickerProduct } from "#/components/business/product-picker";
import { SettingRow } from "#/components/record/setting-row";
import { Button } from "#/components/ui/button";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { useRecsProduct, useUpdateRecsProduct } from "#/lib/queries/recommendations";
import { useSettleMutation } from "#/lib/queries/use-settle-mutation";
import { recsExplainSheet } from "#/views/settings/recommendations/recs-sheets-definition";

/** The most picks a product's "similar" or "goes with" list holds (`docs/recommendations.md` §6.10). */
export const MAX_PICKS = 10;

/**
 * The picker's reason to refuse a new pick once `max` are chosen (a chosen product stays
 * clickable, so it can be unticked), combined with the editor's own rule (not itself).
 */
export function usePickCap(
    selected: readonly number[],
    base: (product: PickerProduct) => string | null,
): (product: PickerProduct) => string | null {
    const t = useTranslations("Products.record.related");
    return useCallback(
        (product: PickerProduct) => {
            const own = base(product);
            if (own !== null) return own;
            return selected.length >= MAX_PICKS && !selected.includes(product.id) ? t("max", { count: MAX_PICKS }) : null;
        },
        [base, selected, t],
    );
}

/**
 * The product's "Also show automatic suggestions" switch (Shopify's pattern, §6.10): off, its
 * own lists show only the picks above. Settle-then-persist: the PATCH fires once the owner stops
 * toggling and only when the value differs from the server's. Hidden until the product is saved.
 */
export function AutomaticSuggestionsRow({ productId }: { productId: number }) {
    const t = useTranslations("Recommendations");
    const query = useRecsProduct(productId);
    if (query.data === undefined) return null;
    return <AutomaticSwitch productId={productId} committed={query.data.automatic} errorTitle={t("saveError")} />;
}

function AutomaticSwitch({ productId, committed, errorTitle }: { productId: number; committed: boolean; errorTitle: string }) {
    const t = useTranslations("Recommendations");
    const update = useUpdateRecsProduct(productId);
    const { pending, isDebouncing, isSaving, setPending } = useSettleMutation<boolean, unknown>({
        committedValue: committed,
        mutate: (next) =>
            update.mutateAsync(next).catch((error: unknown) => {
                toast.add({ title: proxyErrorMessage(error) ?? errorTitle, timeout: 4000, data: { tone: "error" } });
                throw error;
            }),
    });
    const id = "recs-automatic";
    return (
        <SettingRow
            htmlFor={id}
            label={t("automatic.label")}
            hint={
                <>
                    {t("automatic.help")}
                    {isSaving || isDebouncing ? (
                        <span className="ms-2 text-faint">{isSaving ? t("saving") : t("pendingSave")}</span>
                    ) : null}
                </>
            }
            control={
                <Switch id={id} checked={pending} onCheckedChange={() => setPending(!pending)} aria-describedby={`${id}-hint`} />
            }
        />
    );
}

/** «چرا این پیشنهادها؟»: opens the product's explain sheet (mounted with it). */
export function ExplainLink({ productId }: { productId: number }) {
    const t = useTranslations("Products.record.related");
    const open = recsExplainSheet.useOpen();
    return (
        <>
            <Button variant="ghost" size="sm" onClick={() => open({ id: productId })}>
                {t("explain")}
            </Button>
            <recsExplainSheet.Host />
        </>
    );
}

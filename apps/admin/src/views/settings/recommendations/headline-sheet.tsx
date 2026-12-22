"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { MoneyInput } from "#/components/business/money-input";
import { useCategorySource } from "#/components/business/taxonomy-field";
import { LocalizedInput, useEditingLocale } from "#/components/localized";
import { Field } from "#/components/record/field";
import { SettingRow } from "#/components/record/setting-row";
import { Button } from "#/components/ui/button";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { proxyErrorMessage, proxyErrorStatus } from "#/lib/queries/api-client";
import {
    type RecsCategoryCard,
    useRecsCategoryCard,
    useUpdateRecsCategoryCard,
    useUpdateRecsPriceBand,
} from "#/lib/queries/recommendations";
import { useSettleMutation } from "#/lib/queries/use-settle-mutation";
import { SheetFrame, SheetLoading, SheetNotFound, useCloseSheet } from "#/lib/sheets";
import { SheetGuard } from "#/lib/sheets/guard";

import { headlineIn } from "./recs-controls-lib";
import { recsHeadlineSheet } from "./recs-sheets-definition";

/** The headline's length cap (the API's `MAX_HEADLINE`). */
const MAX_HEADLINE = 60;

/**
 * Content of `?sheets=recommendations.headline~<categoryId>`: one category's personal offer card
 * settings. The headline, in the editing language only (one language at a time): saving sends that
 * language alone; an empty field clears it, so the card shows its default «منتخب {category} برای شما».
 * The "{category} under {price}" card (Phase 2, W7): its threshold (empty = the category's median price,
 * rounded up), saved with the headline, and its switch, which saves on its own (settle-then-persist).
 */
export function RecsHeadlineSheet(): ReactNode {
    const params = recsHeadlineSheet.useParams();
    const query = useRecsCategoryCard(params?.id ?? null);
    if (params === null || (query.isError && proxyErrorStatus(query.error) === 404)) return <SheetNotFound />;
    if (query.data === undefined) return <SheetLoading />;
    return <HeadlineForm card={query.data} />;
}

function HeadlineForm({ card }: { card: RecsCategoryCard }) {
    const t = useTranslations("Recommendations.headlineSheet");
    const reasons = useTranslations("Common.reasons");
    const close = useCloseSheet();
    const { editingLocale } = useEditingLocale();
    const categories = useCategorySource();
    const name = categories.nodes.find((node) => Number(node.id) === card.category_id)?.name ?? "";
    const stored = headlineIn(card.headline, editingLocale);
    const [value, setValue] = useState<Record<string, string>>({ ...card.headline });
    const text = headlineIn(value, editingLocale);
    const update = useUpdateRecsCategoryCard(card.category_id);
    const updateBand = useUpdateRecsPriceBand(card.category_id);
    const tooLong = text.trim().length > MAX_HEADLINE;
    const [threshold, setThreshold] = useState<number | null>(card.price_band.threshold);
    const headlineDirty = text.trim() !== stored;
    const thresholdDirty = threshold !== card.price_band.threshold;
    const pending = update.isPending || updateBand.isPending;
    /**
     * The switch autosaves: a flip back to the stored value inside the quiet window writes nothing. The
     * sheet's Save and Cancel do not cover it, so closing the sheet inside the window still sends the
     * flip (`flushOnUnmount`), and Save sends it first.
     */
    const band = useSettleMutation<boolean, unknown>({
        committedValue: card.price_band.enabled,
        mutate: (enabled) => updateBand.mutateAsync({ enabled }),
        flushOnUnmount: true,
    });

    const failed = (error: unknown) =>
        toast.add({
            title: t("failed"),
            description: proxyErrorMessage(error) ?? undefined,
            timeout: 5000,
            data: { tone: "error" },
        });
    const save = async () => {
        try {
            await band.flush();
            if (headlineDirty) await update.mutateAsync({ [editingLocale]: text.trim() });
            if (thresholdDirty) await updateBand.mutateAsync({ threshold });
            toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
            close({ discard: true });
        } catch (error) {
            failed(error);
        }
    };

    return (
        <SheetGuard when={(headlineDirty || thresholdDirty) && !pending}>
            <SheetFrame
                title={t("title")}
                description={name || undefined}
                footer={
                    <>
                        <Button variant="outline" onClick={() => close({ discard: true })} disabled={pending}>
                            {t("cancel")}
                        </Button>
                        <Button
                            variant="primary"
                            onClick={() => void save()}
                            isLoading={pending}
                            disabledReason={
                                tooLong ? t("tooLong") : headlineDirty || thresholdDirty ? undefined : reasons("nothingChanged")
                            }
                        >
                            {t("save")}
                        </Button>
                    </>
                }
            >
                <Field label={t("label")} htmlFor="recs-headline" hint={tooLong ? t("tooLong") : t("hint")}>
                    <LocalizedInput
                        id="recs-headline"
                        value={value}
                        onChange={(next) => setValue({ ...(next as Record<string, string>) })}
                        placeholder={t("placeholder", { category: name })}
                        autoComplete="off"
                        aria-invalid={tooLong || undefined}
                    />
                </Field>
                <div className="mt-6 flex flex-col gap-3 border-border border-t pt-4">
                    <SettingRow
                        htmlFor="recs-price-band-on"
                        label={t("priceBand.title")}
                        hint={t("priceBand.subtitle")}
                        control={
                            <Switch
                                id="recs-price-band-on"
                                aria-describedby="recs-price-band-on-hint"
                                checked={band.pending}
                                onCheckedChange={() => band.setPending(!band.pending)}
                            />
                        }
                    />
                    <Field label={t("priceBand.threshold")} htmlFor="recs-price-band" hint={t("priceBand.thresholdHint")}>
                        <MoneyInput
                            id="recs-price-band"
                            valueMinor={threshold}
                            onChangeMinor={setThreshold}
                            nullable
                            min={0}
                            placeholder={t("priceBand.placeholder")}
                            disabled={!band.pending}
                        />
                    </Field>
                </div>
            </SheetFrame>
        </SheetGuard>
    );
}

"use client";

import { useTranslations } from "next-intl";

import { Field, FieldGrid } from "#/components/record/field";
import { SettingRow } from "#/components/record/setting-row";
import { HelperTooltip } from "#/components/ui/helper-tooltip";
import { NumberField } from "#/components/ui/number-field";
import { Switch } from "#/components/ui/switch";

import type { StockDraft } from "../schema";

import { EnumSelect } from "./shared";

const BACKORDERS = ["no", "notify", "yes"] as const;
const STOCK_STATUSES = ["instock", "outofstock", "onbackorder"] as const;

/**
 * One inventory row's settings (`docs/detail-pages.md` §2.2 item 4): «پیگیری موجودی», then the
 * quantity, the low-stock threshold and backorders while tracked, or the hand-picked status while
 * not. Controlled: the simple product binds it to `stock`, the version sheet to its draft. Nothing
 * here writes to the server; the header Save does.
 */
export function StockFields({
    idPrefix,
    value,
    onChange,
    defaultThreshold,
    showBackorderTip = true,
}: {
    idPrefix: string;
    value: StockDraft;
    onChange: (next: StockDraft) => void;
    defaultThreshold: number;
    /** The backorders tooltip counts toward the page's three; the version sheet repeats the field without it. */
    showBackorderTip?: boolean;
}) {
    const t = useTranslations("Products.record.stock");
    const set = (patch: Partial<StockDraft>) => onChange({ ...value, ...patch });
    return (
        <div className="flex flex-col gap-4">
            <SettingRow
                htmlFor={`${idPrefix}-manage`}
                label={t("manage")}
                hint={t("manageHint")}
                control={
                    <Switch
                        id={`${idPrefix}-manage`}
                        aria-describedby={`${idPrefix}-manage-hint`}
                        checked={value.manageStock}
                        onCheckedChange={(checked) => set({ manageStock: checked })}
                    />
                }
            />
            {value.manageStock ? (
                <FieldGrid cols={3}>
                    <Field label={t("quantity")} htmlFor={`${idPrefix}-quantity`}>
                        <NumberField
                            id={`${idPrefix}-quantity`}
                            value={value.quantity}
                            onValueChange={(next) => set({ quantity: Math.max(0, Math.round(next ?? 0)) })}
                            min={0}
                            step={1}
                        />
                    </Field>
                    <Field label={t("lowThreshold")} htmlFor={`${idPrefix}-threshold`}>
                        <NumberField
                            id={`${idPrefix}-threshold`}
                            value={value.lowStockThreshold}
                            nullable
                            onValueChange={(next) =>
                                set({ lowStockThreshold: next === null ? null : Math.max(0, Math.round(next)) })
                            }
                            min={0}
                            step={1}
                            placeholder={t("lowThresholdPlaceholder", { count: defaultThreshold })}
                        />
                    </Field>
                    <Field
                        label={t("backorders")}
                        htmlFor={`${idPrefix}-backorders`}
                        labelAddon={showBackorderTip ? <HelperTooltip>{t("backordersTip")}</HelperTooltip> : undefined}
                    >
                        <EnumSelect
                            id={`${idPrefix}-backorders`}
                            value={value.backorders}
                            options={BACKORDERS}
                            label={(option) => t(`backorderOptions.${option}`)}
                            onChange={(next) => set({ backorders: next })}
                        />
                    </Field>
                </FieldGrid>
            ) : (
                <FieldGrid>
                    <Field label={t("status")} htmlFor={`${idPrefix}-status`}>
                        <EnumSelect
                            id={`${idPrefix}-status`}
                            value={value.stockStatus}
                            options={STOCK_STATUSES}
                            label={(option) => t(`statusOptions.${option}`)}
                            onChange={(next) => set({ stockStatus: next })}
                        />
                    </Field>
                </FieldGrid>
            )}
        </div>
    );
}

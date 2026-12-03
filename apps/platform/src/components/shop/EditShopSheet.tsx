"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useState } from "react";

import { Code } from "#/components/Code";
import { ConsoleSelect } from "#/components/ConsoleSelect";
import { useCurrencyOptions } from "#/components/shop/currency-options";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { TriangleAlert } from "#/icons";
import { fieldErrors } from "#/lib/errors";
import { templateOptions, usePlans, useStorefrontTemplates, useUpdateTenant } from "#/lib/queries";
import { SheetFrame, SheetNotFound, useCloseSheet } from "#/lib/sheets";
import type { TenantDetail } from "#/lib/types";

import { editShopSheet } from "./edit-shop-sheet-definition";

/**
 * "Edit shop…" (C4/C6): name, storefront template (a select over the API's registry), currency (new orders only), and the plan. A plan change
 * goes through a confirm because it also moves the shop's DB tier; the subscription editor (M3)
 * will take this over. The parent re-keys it per opening so the form seeds from fresh server state.
 */
export function EditShopSheet({ shop }: { shop: TenantDetail }): ReactNode {
    const target = editShopSheet.useParams();
    if (target === null || target.id !== shop.id) return <SheetNotFound />;
    return <EditShopForm shop={shop} />;
}

/** The form, seeded once per opening from the shop on the page. */
function EditShopForm({ shop }: { shop: TenantDetail }) {
    const closeSheet = useCloseSheet();
    const onOpenChange = (_open: false) => closeSheet({ discard: true });
    const t = useTranslations("EditShop");
    const tc = useTranslations("Common");
    const plans = usePlans();
    const templates = useStorefrontTemplates();
    const currencyOptions = useCurrencyOptions();
    const update = useUpdateTenant(shop.id);
    const [name, setName] = useState(shop.name);
    const [templateKey, setTemplateKey] = useState(shop.template_key);
    const [currency, setCurrency] = useState(shop.currency_code);
    const [planKey, setPlanKey] = useState(shop.plan.key);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [confirmPlan, setConfirmPlan] = useState(false);

    const patch: Record<string, unknown> = {};
    if (name.trim() !== shop.name) patch.name = name.trim();
    if (templateKey !== shop.template_key) patch.template_key = templateKey;
    if (currency !== shop.currency_code) patch.currency_code = currency;
    if (planKey !== shop.plan.key) patch.plan_key = planKey;
    const dirty = Object.keys(patch).length > 0;

    function save() {
        update.mutate(patch, {
            onSuccess: () => onOpenChange(false),
            onError: (err) => setErrors(fieldErrors(err)),
        });
    }

    function onSubmit(e: FormEvent) {
        e.preventDefault();
        if (!dirty) return;
        if (patch.plan_key !== undefined) {
            setConfirmPlan(true);
            return;
        }
        save();
    }

    const nextPlan = plans.data?.find((p) => p.key === planKey);

    return (
        <>
            <SheetFrame
                title={t("title")}
                description={<Code>{shop.slug}</Code>}
                footer={
                    <div className="flex justify-end gap-2">
                        <Button variant="outline" onClick={() => onOpenChange(false)}>
                            {tc("cancel")}
                        </Button>
                        <Button variant="primary" type="submit" form="edit-shop" disabled={!dirty} isLoading={update.isPending}>
                            {tc("save")}
                        </Button>
                    </div>
                }
            >
                <form id="edit-shop" onSubmit={onSubmit} className="flex flex-col gap-4">
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="edit-name">{t("name")}</Label>
                        <Input
                            id="edit-name"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            aria-invalid={Boolean(errors.name)}
                        />
                        {errors.name ? <span className="text-danger text-xs">{errors.name}</span> : null}
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <Label>{t("templateKey")}</Label>
                        <ConsoleSelect
                            ariaLabel={t("templateKey")}
                            value={templateKey}
                            onValueChange={setTemplateKey}
                            options={templateOptions(templates.data, shop.template_key)}
                        />
                        {errors.template_key ? <span className="text-danger text-xs">{errors.template_key}</span> : null}
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <Label>{t("currency")}</Label>
                        <ConsoleSelect
                            ariaLabel={t("currency")}
                            value={currency}
                            onValueChange={setCurrency}
                            options={currencyOptions}
                        />
                        {currency !== shop.currency_code ? (
                            <p className="flex items-center gap-1.5 text-warning text-xs">
                                <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
                                {t("currencyWarning")}
                            </p>
                        ) : null}
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <Label>{t("plan")}</Label>
                        <ConsoleSelect
                            ariaLabel={t("plan")}
                            value={planKey}
                            onValueChange={setPlanKey}
                            options={(plans.data ?? []).map((p) => ({ value: p.key, label: p.name }))}
                        />
                        {errors.plan_key ? <span className="text-danger text-xs">{errors.plan_key}</span> : null}
                    </div>
                </form>
            </SheetFrame>
            <ConfirmDialog
                open={confirmPlan}
                onOpenChange={setConfirmPlan}
                title={t("planConfirmTitle")}
                description={t("planConfirmBody", { from: shop.plan.name, to: nextPlan?.name ?? planKey })}
                confirmLabel={t("planConfirm")}
                cancelLabel={tc("cancel")}
                tone="warning"
                onConfirm={() =>
                    update.mutateAsync(patch).then(
                        () => onOpenChange(false),
                        (err: unknown) => {
                            setErrors(fieldErrors(err));
                            throw err;
                        },
                    )
                }
            />
        </>
    );
}

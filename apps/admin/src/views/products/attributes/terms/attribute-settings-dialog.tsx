"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";

import { useEditingLocale } from "#/components/localized";
import { Field } from "#/components/record/field";
import { SettingRow } from "#/components/record/setting-row";
import { Button } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import type { AdminAttribute } from "#/lib/types";

import { useUpdateAttribute } from "../queries";

const ORDER_BY_OPTIONS: AdminAttribute["orderBy"][] = ["menu_order", "name", "id"];

/**
 * «تنظیمات ویژگی» (`docs/detail-pages.md` §4.A «Attribute terms»), a record dialog (`md`) opened from
 * the terms workbench's overflow: the name, the code (fixed after create, shown in `<bdi>`), the
 * archive pages switch and «ترتیب مقادیر». In the custom order the terms are dragged in the list.
 * Mount it through `OverlayTarget`, so each opening re-seeds the fields.
 */
export function AttributeSettingsDialog({
    open,
    attribute,
    onClose,
}: {
    open: boolean;
    attribute: AdminAttribute;
    onClose: () => void;
}) {
    const mainLocale = useEditingLocale().mainLocale as Locale;
    const t = useTranslations("AttributeTerms.settings");
    const reasons = useTranslations("Common.reasons");
    const tFields = useTranslations("Attributes.inspector.fields");
    const tOrderBy = useTranslations("Attributes.orderBy");
    const queryClient = useQueryClient();
    const update = useUpdateAttribute();
    const [name, setName] = useState(attribute.name[mainLocale] ?? "");
    const [hasArchives, setHasArchives] = useState(attribute.hasArchives);
    const [orderBy, setOrderBy] = useState(attribute.orderBy);
    const dirty =
        name.trim() !== (attribute.name[mainLocale] ?? "") ||
        hasArchives !== attribute.hasArchives ||
        orderBy !== attribute.orderBy;
    const nameMissing = name.trim() === "";

    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (!dirty || nameMissing) return;
        update.mutate(
            { id: attribute.id, name: name.trim(), hasArchives, orderBy },
            {
                onSuccess: () => {
                    void queryClient.invalidateQueries({ queryKey: ["admin", "attributes", "detail", attribute.id] });
                    toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
                    onClose();
                },
                onError: (error) =>
                    toast.add({
                        title: t("saveFailed"),
                        description: proxyErrorMessage(error) ?? undefined,
                        timeout: 5000,
                        data: { tone: "error" },
                    }),
            },
        );
    };

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (!next) onClose();
            }}
            title={t("title")}
            size="md"
            footer={
                <>
                    <Button type="button" variant="ghost" onClick={onClose} disabled={update.isPending}>
                        {t("cancel")}
                    </Button>
                    <Button
                        variant="primary"
                        type="submit"
                        form="attribute-settings-form"
                        isLoading={update.isPending}
                        disabledReason={nameMissing ? reasons("nameRequired") : dirty ? undefined : reasons("nothingChanged")}
                    >
                        {t("save")}
                    </Button>
                </>
            }
        >
            <form id="attribute-settings-form" onSubmit={submit} className="flex flex-col gap-4">
                <Field
                    label={tFields("name.label")}
                    htmlFor="attribute-settings-name"
                    required
                    error={nameMissing ? t("nameRequired") : undefined}
                >
                    <Input
                        id="attribute-settings-name"
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        aria-invalid={nameMissing || undefined}
                        autoComplete="off"
                    />
                </Field>
                <Field label={tFields("slug.label")} htmlFor="attribute-settings-code" hint={t("codeFixed")}>
                    <Input
                        id="attribute-settings-code"
                        value={attribute.code}
                        dir="ltr"
                        readOnly
                        disabled
                        aria-describedby="attribute-settings-code-hint"
                        className="text-start"
                    />
                </Field>
                <Field
                    label={t("orderBy")}
                    htmlFor="attribute-settings-order"
                    hint={orderBy === "menu_order" ? t("orderByManualHint") : tFields("orderBy.hint")}
                >
                    <Select value={orderBy} onValueChange={(value) => setOrderBy(value as AdminAttribute["orderBy"])}>
                        <SelectTrigger id="attribute-settings-order" aria-describedby="attribute-settings-order-hint">
                            <SelectValue>{(value) => tOrderBy(String(value) as never)}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            {ORDER_BY_OPTIONS.map((option) => (
                                <SelectItem key={option} value={option}>
                                    {tOrderBy(option)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </Field>
                <SettingRow
                    htmlFor="attribute-settings-archives"
                    label={tFields("hasArchives.label")}
                    hint={tFields("hasArchives.hint")}
                    control={
                        <Switch
                            id="attribute-settings-archives"
                            checked={hasArchives}
                            onCheckedChange={(next) => setHasArchives(next === true)}
                            aria-describedby="attribute-settings-archives-hint"
                        />
                    }
                />
            </form>
        </Dialog>
    );
}

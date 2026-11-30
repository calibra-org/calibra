"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useId, useState } from "react";

import { MediaFieldPreview } from "#/components/media-picker";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Sheet } from "#/components/ui/sheet";
import { Switch } from "#/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#/components/ui/tabs";
import { toast } from "#/components/ui/toast";
import { Save } from "#/icons";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { type AdminBannerPlacement, useCreateBanner, useUpdateBanner } from "#/lib/queries/banners";
import { IsoDateField } from "#/views/coupons/shared/iso-date-field";

import {
    aspectRatioOf,
    BANNER_LOCALES,
    type BannerCopy,
    type BannerDraft,
    type BannerLocale,
    draftToCreate,
    draftToUpdate,
    isInvertedWindow,
    isPlausibleLink,
    type ScheduleField,
} from "./banner-form";
import { BannerPreview } from "./banner-preview";

interface BannerSheetProps {
    open: boolean;
    /** The draft the sheet opens with (`id: null` = a new banner). */
    initial: BannerDraft;
    placement: AdminBannerPlacement;
    onClose: () => void;
}

/**
 * Create / edit sheet for one banner: desktop + optional mobile artwork from the media library,
 * link, per-locale alt text and optional overlay copy, schedule window and the active flag, with a
 * live preview at the placement's real desktop and mobile ratios. Saving is an explicit commit (one
 * request); API rule failures (link, window, capacity) come back as localized toasts.
 */
export function BannerSheet({ open, initial, placement, onClose }: BannerSheetProps) {
    const t = useTranslations("Banners.sheet");
    const locale = useLocale() as Locale;
    const [draft, setDraft] = useState<BannerDraft>(initial);
    const [copyLocale, setCopyLocale] = useState<BannerLocale>(locale === "en" ? "en" : "fa");
    const create = useCreateBanner();
    const update = useUpdateBanner();
    const saving = create.isPending || update.isPending;
    const formId = useId();
    const isNew = draft.id === null;

    const linkInvalid = !isPlausibleLink(draft.link);
    const windowInvalid = isInvertedWindow(draft.startsAt, draft.endsAt);
    const canSave = draft.desktop !== null && !linkInvalid && !windowInvalid && !saving;

    const setCopy = (target: BannerLocale, field: keyof BannerCopy, value: string) =>
        setDraft((current) => ({ ...current, copy: { ...current.copy, [target]: { ...current.copy[target], [field]: value } } }));

    const submit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!canSave) return;
        try {
            if (draft.id === null) {
                const body = draftToCreate(draft);
                if (body === null) return;
                await create.mutateAsync(body);
            } else {
                await update.mutateAsync({ id: draft.id, body: draftToUpdate(draft) });
            }
            toast.add({ title: isNew ? t("created") : t("saved"), timeout: 2500, data: { tone: "success" } });
            onClose();
        } catch (error) {
            toast.add({ title: proxyErrorMessage(error) ?? t("saveError"), timeout: 5000, data: { tone: "error" } });
        }
    };

    const desktopAspect = aspectRatioOf(placement.desktop);
    const mobileAspect = aspectRatioOf(placement.mobile);

    return (
        <Sheet
            open={open}
            onOpenChange={(next) => {
                if (!next) onClose();
            }}
            size="xl"
            title={isNew ? t("createTitle") : t("editTitle")}
            description={t("description", {
                width: placement.desktop.width,
                height: placement.desktop.height,
                mobileWidth: placement.mobile.width,
                mobileHeight: placement.mobile.height,
            })}
            footer={
                <div className="flex w-full items-center justify-end gap-2">
                    <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
                        {t("cancel")}
                    </Button>
                    <Button type="submit" form={formId} disabled={!canSave}>
                        <Save className="size-4" aria-hidden="true" />
                        {isNew ? t("create") : t("save")}
                    </Button>
                </div>
            }
        >
            <form id={formId} onSubmit={submit} className="grid gap-6">
                <BannerPreview
                    desktopUrl={draft.desktop?.url ?? null}
                    mobileUrl={draft.mobile?.url ?? null}
                    desktopAspect={desktopAspect}
                    mobileAspect={mobileAspect}
                    copy={draft.copy[copyLocale]}
                />

                <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
                    <MediaFieldPreview
                        label={t("desktopImage", { width: placement.desktop.width, height: placement.desktop.height })}
                        value={draft.desktop}
                        onChange={(next) => setDraft((current) => ({ ...current, desktop: next }))}
                        aspectRatio={desktopAspect}
                        previewSize="large"
                        fit="cover"
                    />
                    <MediaFieldPreview
                        label={t("mobileImage", { width: placement.mobile.width, height: placement.mobile.height })}
                        value={draft.mobile}
                        onChange={(next) => setDraft((current) => ({ ...current, mobile: next }))}
                        aspectRatio={mobileAspect}
                        previewSize="large"
                        fit="cover"
                    />
                </div>
                {draft.desktop === null ? <p className="-mt-4 text-muted-foreground text-xs">{t("desktopRequired")}</p> : null}

                <div className="grid gap-2">
                    <Label htmlFor={`${formId}-link`}>{t("link")}</Label>
                    <Input
                        id={`${formId}-link`}
                        dir="ltr"
                        value={draft.link}
                        onChange={(event) => setDraft((current) => ({ ...current, link: event.target.value }))}
                        placeholder="/category/phones"
                        aria-invalid={linkInvalid || undefined}
                        aria-describedby={`${formId}-link-hint`}
                        autoComplete="off"
                    />
                    <p
                        id={`${formId}-link-hint`}
                        className={linkInvalid ? "text-destructive text-xs" : "text-muted-foreground text-xs"}
                    >
                        {linkInvalid ? t("linkInvalid") : t("linkHint")}
                    </p>
                </div>

                <Tabs value={copyLocale} onValueChange={(next) => setCopyLocale(next as BannerLocale)}>
                    <div className="flex items-center justify-between gap-3">
                        <span className="font-medium text-sm">{t("copy")}</span>
                        <TabsList>
                            {BANNER_LOCALES.map((code) => (
                                <TabsTrigger key={code} value={code}>
                                    {t(`locales.${code}`)}
                                </TabsTrigger>
                            ))}
                        </TabsList>
                    </div>
                    {BANNER_LOCALES.map((code) => (
                        <TabsContent key={code} value={code} className="grid gap-3 pt-3">
                            <CopyField
                                id={`${formId}-${code}-alt`}
                                label={t("alt")}
                                hint={t("altHint")}
                                value={draft.copy[code].alt}
                                maxLength={200}
                                dir={code === "fa" ? "rtl" : "ltr"}
                                onChange={(value) => setCopy(code, "alt", value)}
                            />
                            <p className="text-muted-foreground text-xs">{t("copyHint")}</p>
                            <CopyField
                                id={`${formId}-${code}-title`}
                                label={t("title")}
                                value={draft.copy[code].title}
                                maxLength={120}
                                dir={code === "fa" ? "rtl" : "ltr"}
                                onChange={(value) => setCopy(code, "title", value)}
                            />
                            <CopyField
                                id={`${formId}-${code}-subtitle`}
                                label={t("subtitle")}
                                value={draft.copy[code].subtitle}
                                maxLength={200}
                                dir={code === "fa" ? "rtl" : "ltr"}
                                onChange={(value) => setCopy(code, "subtitle", value)}
                            />
                            <CopyField
                                id={`${formId}-${code}-cta`}
                                label={t("cta")}
                                value={draft.copy[code].cta}
                                maxLength={40}
                                dir={code === "fa" ? "rtl" : "ltr"}
                                onChange={(value) => setCopy(code, "cta", value)}
                            />
                        </TabsContent>
                    ))}
                </Tabs>

                <fieldset className="grid gap-3">
                    <legend className="mb-2 font-medium text-sm">{t("schedule")}</legend>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <ScheduleInput
                            id={`${formId}-start`}
                            label={t("startsAt")}
                            value={draft.startsAt}
                            onChange={(next) => setDraft((current) => ({ ...current, startsAt: next }))}
                        />
                        <ScheduleInput
                            id={`${formId}-end`}
                            label={t("endsAt")}
                            value={draft.endsAt}
                            invalid={windowInvalid}
                            onChange={(next) => setDraft((current) => ({ ...current, endsAt: next }))}
                        />
                    </div>
                    <p className={windowInvalid ? "text-destructive text-xs" : "text-muted-foreground text-xs"}>
                        {windowInvalid ? t("windowInvalid") : t("scheduleHint")}
                    </p>
                </fieldset>

                <div className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
                    <div className="grid gap-0.5">
                        <Label htmlFor={`${formId}-active`}>{t("active")}</Label>
                        <p className="text-muted-foreground text-xs">{t("activeHint")}</p>
                    </div>
                    <Switch
                        id={`${formId}-active`}
                        checked={draft.isActive}
                        onCheckedChange={(checked) => setDraft((current) => ({ ...current, isActive: checked }))}
                    />
                </div>
            </form>
        </Sheet>
    );
}

interface CopyFieldProps {
    id: string;
    label: string;
    hint?: string;
    value: string;
    maxLength: number;
    dir: "rtl" | "ltr";
    onChange: (value: string) => void;
}

function CopyField({ id, label, hint, value, maxLength, dir, onChange }: CopyFieldProps) {
    return (
        <div className="grid gap-1.5">
            <Label htmlFor={id}>{label}</Label>
            <Input
                id={id}
                dir={dir}
                value={value}
                maxLength={maxLength}
                onChange={(event) => onChange(event.target.value)}
                autoComplete="off"
            />
            {hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
        </div>
    );
}

interface ScheduleInputProps {
    id: string;
    label: string;
    value: ScheduleField;
    invalid?: boolean;
    onChange: (next: ScheduleField) => void;
}

/**
 * A schedule bound: the shared calendar picker (Jalali under fa) for the day plus a time input.
 * The time is a native `type="time"` field through the panel-kit `Input` — Base UI
 * has no time picker, and the native one gives every platform its own accessible spinner.
 */
function ScheduleInput({ id, label, value, invalid = false, onChange }: ScheduleInputProps) {
    const t = useTranslations("Banners.sheet");
    return (
        <div className="grid gap-1.5">
            <div className="grid grid-cols-[1fr_auto] items-end gap-2">
                <IsoDateField
                    label={label}
                    value={value.date}
                    placeholder={t("noBound")}
                    aria-invalid={invalid || undefined}
                    onChange={(date) => onChange({ date, time: date === "" ? "" : value.time })}
                />
                <Input
                    id={id}
                    type="time"
                    dir="ltr"
                    aria-label={t("time", { label })}
                    className="w-28"
                    value={value.time}
                    disabled={value.date === ""}
                    onChange={(event) => onChange({ ...value, time: event.target.value })}
                />
            </div>
        </div>
    );
}

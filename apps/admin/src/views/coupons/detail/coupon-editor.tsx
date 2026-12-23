"use client";

import { OverlayTarget } from "@raayti/panel-kit/motion";
import { useTabTitle } from "@raayti/panel-kit/tab";
import type { Locale } from "@raayti/shared/i18n";
import { titleParts, titleValue } from "@raayti/shared/tab";
import { useLocale, useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Controller, type FieldPath, useForm, type UseFormReturn, useWatch } from "react-hook-form";

import { ProductPicker } from "#/components/business/product-picker";
import { BrandField, CategoryField } from "#/components/business/taxonomy-field";
import { EmptyState } from "#/components/empty-state";
import { localizedName, useEditingLocale, useLocalizedControlProps } from "#/components/localized";
import { CopyButton } from "#/components/record/copy-field";
import { Disclosure } from "#/components/record/disclosure";
import { Field, FieldGrid, fieldDescribedBy } from "#/components/record/field";
import { KeyValue, KeyValueList } from "#/components/record/key-value-list";
import { RecordBanner } from "#/components/record/next-step";
import { RecordCard } from "#/components/record/record-card";
import { RecordSaveButton, useRecordForm } from "#/components/record/record-form";
import { type RecordMenuItem, RecordOverflowMenu } from "#/components/record/record-header";
import { RecordPage } from "#/components/record/record-page";
import { RecordPageSkeleton } from "#/components/record/record-skeleton";
import { RecordLoadError, RecordNotFound } from "#/components/record/record-states";
import { RecordStats } from "#/components/record/record-stats";
import { SettingRow, SettingRowGroup } from "#/components/record/setting-row";
import { StatusBadge } from "#/components/StatusBadge";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import { useCopyToClipboard } from "#/components/ui/data-grid/cells/copy-button";
import { Input } from "#/components/ui/input";
import { MoneyInput } from "#/components/ui/money-input";
import { NumberField } from "#/components/ui/number-field";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { Copy, CopyPlus, FlaskConical, RefreshCw, Trash2, X } from "#/icons";
import { isCouponId } from "#/lib/adapters/coupons";
import { formatDate, formatMoney, formatNumber, formatOrderNumber, formatRelativeTime } from "#/lib/format";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { runWithToast } from "#/lib/mutation-toast";
import { proxyErrorStatus } from "#/lib/queries/api-client";
import {
    type CouponRedemptionRow,
    useCoupon,
    useCouponCodeCheck,
    useCouponRedemptions,
    useCreateCoupon,
    useDeleteCoupon,
    useUpdateCoupon,
} from "#/lib/queries/coupons";
import { routes } from "#/lib/routes";
import { scopeFilter } from "#/lib/table-view";
import type { AdminCoupon, CouponDiscountType } from "#/lib/types";
import { type CouponSaveError, parseCouponSaveError } from "#/views/coupons/detail/coupon-save-errors";
import { couponExpirySheet, couponTestSheet } from "#/views/coupons/dialogs/coupon-sheets-definition";
import { IncludeExcludePicker, type IncludeExcludeValue } from "#/views/coupons/shared/include-exclude-picker";
import { IsoDateField } from "#/views/coupons/shared/iso-date-field";

import { couponDateToIso } from "./coupon-dates";
import {
    COUPON_FIELD_ORDER,
    type CouponForm,
    couponCreatePayload,
    couponPatchPayload,
    couponToForm,
    EMPTY_COUPON_FORM,
    isRunningLow,
} from "./coupon-form";
import { couponDiscountLabel, couponSummary, type CouponSummaryFormat } from "./coupon-summary";

/** Loaded with the first duplication: few visits to a coupon make one. */
const DuplicateCouponDialog = dynamic(
    () => import("#/views/coupons/dialogs/duplicate-dialog").then((module) => module.DuplicateCouponDialog),
    { ssr: false },
);

type EditorT = ReturnType<typeof useTranslations<"Coupons.editor">>;

interface CouponEditorProps {
    /** Existing coupon id when editing; `null` for the create flow. */
    id: number | null;
}

/**
 * The coupon record page (`docs/detail-pages.md` §4.A), archetype A. It is the reference
 * implementation of the record kit (`components/record`): one react-hook-form form saved from the
 * header primary (or ⌘S), «N تغییر ذخیره‌نشده» + «انصراف» in the sticky header, the leave guard, the
 * live summary lead, the stats strip and the redemptions card.
 *
 * This shell only resolves which record to show: the route skeleton while it loads, a not-found or
 * load-error page, else {@link CouponRecord} keyed by the coupon so a new id re-seeds the form.
 */
export function CouponEditor({ id }: CouponEditorProps) {
    const t = useTranslations("Coupons.editor");
    const isNew = id === null;
    const validId = isCouponId(id);
    const { data: coupon, isPending, error, refetch, isRefetching } = useCoupon(id);

    if (isNew) return <CouponRecord coupon={null} />;
    if (validId && isPending) return <RecordPageSkeleton archetype="split" stats mainCards={4} asideCards={1} />;
    if (coupon !== undefined) return <CouponRecord key={coupon.id} coupon={coupon} />;

    /**
     * An existing-coupon URL whose coupon can't be shown: a malformed id, a 404 (deleted, never
     * existed, another shop) or a failed load. Never fall through to the form: Save would PATCH the
     * id with blank data. A failed background refetch keeps the cached coupon, so it stays on the form.
     */
    const notFound = !validId || proxyErrorStatus(error) === 404;
    return (
        <RecordPage
            archetype="single"
            header={{
                title: t("resource"),
                back: { href: routes.coupons.list.generate(), label: t("backToList") },
                sticky: false,
            }}
            main={
                notFound ? (
                    <RecordNotFound
                        resource={t("resource")}
                        backHref={routes.coupons.list.generate()}
                        backLabel={t("backToList")}
                    />
                ) : (
                    <RecordLoadError onRetry={() => void refetch()} isRetrying={isRefetching} />
                )
            }
        />
    );
}

/** Eight characters from an alphabet with no look-alikes (no 0/O, 1/I/L). */
function randomCode(): string {
    const pool = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    let out = "";
    for (let i = 0; i < 8; i += 1) out += pool[Math.floor(Math.random() * pool.length)];
    return out;
}

/** The coupon's state as the shared status pill, the same tones as the coupons list. */
function StatusChip({ coupon, now, t }: { coupon: AdminCoupon; now: number; t: (key: string) => string }) {
    if (coupon.deletedAt !== null) return <StatusBadge tone="neutral">{t("trashed")}</StatusBadge>;
    if (coupon.expiresAt !== null && new Date(coupon.expiresAt).getTime() < now) {
        return <StatusBadge tone="danger">{t("expired")}</StatusBadge>;
    }
    if (coupon.status === "disabled") return <StatusBadge tone="neutral">{t("disabled")}</StatusBadge>;
    if (coupon.startsAt !== null && new Date(coupon.startsAt).getTime() > now) {
        return <StatusBadge tone="info">{t("scheduled")}</StatusBadge>;
    }
    return <StatusBadge tone="success">{t("active")}</StatusBadge>;
}

/** Locale-bound formatters for `couponSummary`. */
function useSummaryFormat(t: EditorT, locale: Locale): CouponSummaryFormat {
    return {
        t: (key, values) => t(`summary.${key}` as never, values as never),
        number: (value) => formatNumber(value, locale),
        money: (minor) => formatMoney(minor, locale),
        day: (day) => formatDate(couponDateToIso(day, "start") ?? day, locale),
    };
}

/** Whether the code check blocks the save, and the hint under the code field. */
function useCodeCheck(code: string, savedCode: string, isNew: boolean, t: EditorT) {
    const changed = isNew || code.trim().toUpperCase() !== savedCode.trim().toUpperCase();
    const check = useCouponCodeCheck(code, changed);
    if (!changed || code.trim().length < 2) return { blocking: false, hint: undefined, tone: "muted" as const };
    if (check.isFetching && check.data === undefined) return { blocking: false, hint: t("codeChecking"), tone: "muted" as const };
    if (check.data?.available === false) {
        const suggestion = check.data.suggestion;
        return {
            blocking: true,
            hint: suggestion === null ? t("codeTaken") : t("codeTakenWithSuggestion", { suggestion }),
            tone: "danger" as const,
        };
    }
    if (check.data?.available === true) return { blocking: false, hint: t("codeAvailable"), tone: "success" as const };
    return { blocking: false, hint: undefined, tone: "muted" as const };
}

/** The toast line for a failed save: the API's own reason when it gave one, else ours. */
function failureDescription(parsed: CouponSaveError, t: EditorT): string {
    if (parsed.status === undefined) return t("errors.network");
    if (parsed.status === 404) return t("errors.goneWhileEditing");
    return parsed.otherMessages[0] ?? Object.values(parsed.fieldErrors)[0] ?? t("errors.generic");
}

function CouponRecord({ coupon }: { coupon: AdminCoupon | null }) {
    const t = useTranslations("Coupons.editor");
    const reasons = useTranslations("Common.reasons");
    const tList = useTranslations("Coupons");
    const locale = useLocale() as Locale;
    const router = useRouter();
    const searchParams = useSearchParams();
    const copy = useCopyToClipboard();
    const isNew = coupon === null;
    const couponId = coupon?.id ?? 0;

    const createMutation = useCreateCoupon();
    const updateMutation = useUpdateCoupon(couponId);
    const deleteMutation = useDeleteCoupon();
    /** «Now» for the status pill, fixed per mount so a render never flips it mid-way. */
    const [now] = useState(Date.now);

    /**
     * The server's copy as form values: the PATCH diff's baseline. A save invalidates the coupon
     * query, so the baseline follows the server once the refetch lands.
     */
    const { editingLocale } = useEditingLocale();
    const saved = useMemo(() => (coupon === null ? EMPTY_COUPON_FORM : couponToForm(coupon)), [coupon]);
    const form = useForm<CouponForm>({ defaultValues: saved, mode: "onSubmit" });
    const code = useWatch({ control: form.control, name: "code" });
    const codeCheck = useCodeCheck(code, saved.code, isNew, t);
    const isTrashed = coupon?.deletedAt !== null && coupon?.deletedAt !== undefined;

    /** A refetch (after a save, another tab, the expiry sheet) re-seeds the form while it is pristine. */
    useEffect(() => {
        if (!form.formState.isDirty) form.reset(saved);
    }, [saved, form]);

    const expired = coupon !== null && coupon.expiresAt !== null && new Date(coupon.expiresAt).getTime() < now;
    const tabState = isTrashed ? t("trashed") : expired ? t("expired") : t("resource");
    useTabTitle(coupon === null ? null : titleParts(titleValue(coupon.code, locale), tabState));

    const record = useRecordForm({
        form,
        fieldOrder: COUPON_FIELD_ORDER,
        disabledReason: codeCheck.blocking && !isTrashed ? codeCheck.hint : undefined,
        pristineReason: isNew ? reasons("codeRequired") : undefined,
        canSave: !isTrashed,
        onSubmit: async (values, { leave, applyServerErrors }) => {
            try {
                if (coupon === null) {
                    const created = await createMutation.mutateAsync(couponCreatePayload(values, editingLocale));
                    form.reset(values);
                    toast.add({ title: t("created"), timeout: 2500, data: { tone: "success" } });
                    await leave(() => router.replace(routes.coupons.detail.generate({ id: created.data.id })));
                    return;
                }
                const body = couponPatchPayload(values, saved, coupon, editingLocale);
                if (Object.keys(body).length > 0) await updateMutation.mutateAsync(body);
                form.reset(values);
                toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
            } catch (error) {
                const parsed = parseCouponSaveError(error);
                applyServerErrors(parsed.fieldErrors);
                toast.add({
                    title: t("errors.saveFailed"),
                    description: failureDescription(parsed, t),
                    timeout: 6000,
                    data: { tone: "error" },
                });
            }
        },
    });

    /** The list's row menu deep-links into these (`?quickTest=1`, `?duplicate=1`, `?extendExpiry=1`). */
    const [duplicateOpen, setDuplicateOpen] = useState(() => coupon !== null && searchParams.get("duplicate") === "1");
    /** Stays mounted after the first opening, so closing can animate. */
    const [duplicateMounted, setDuplicateMounted] = useState(duplicateOpen);
    const openQuickTest = couponTestSheet.useOpen();
    const openExpiry = couponExpirySheet.useOpen();
    const sheetCouponId = coupon === null ? null : Number(coupon.id);
    /** The old `?extendExpiry=1` / `?quickTest=1` deep links open the `?sheets=` layer once (replace, not push). */
    const legacySheet = useRef(
        sheetCouponId !== null && (searchParams.get("extendExpiry") === "1" || searchParams.get("quickTest") === "1"),
    );
    useEffect(() => {
        if (!legacySheet.current || sheetCouponId === null) return;
        legacySheet.current = false;
        if (searchParams.get("extendExpiry") === "1") openExpiry({ id: sheetCouponId }, { replace: true });
        else openQuickTest({ id: sheetCouponId }, { replace: true });
    }, [sheetCouponId, searchParams, openExpiry, openQuickTest]);
    /**
     * The expiry sheet saves on its own; when the server's expiry moves, the form's baseline for that
     * field follows (unless the operator is editing it), so the next save never writes the old date back.
     */
    useEffect(() => {
        if (!form.getFieldState("expiresAt").isDirty) form.resetField("expiresAt", { defaultValue: saved.expiresAt });
    }, [saved.expiresAt, form]);
    const [deleting, setDeleting] = useState<AdminCoupon | null>(null);

    const summaryFormat = useSummaryFormat(t, locale);

    const overflow: RecordMenuItem[] =
        coupon === null
            ? []
            : [
                  {
                      id: "duplicate",
                      label: t("actions.duplicate"),
                      icon: <CopyPlus aria-hidden="true" />,
                      onSelect: () => {
                          setDuplicateMounted(true);
                          setDuplicateOpen(true);
                      },
                  },
                  {
                      id: "test",
                      label: t("actions.quickTest"),
                      icon: <FlaskConical aria-hidden="true" />,
                      onSelect: () => openQuickTest({ id: Number(coupon.id) }),
                  },
                  {
                      id: "expiry",
                      label: t("actions.extendExpiry"),
                      onSelect: () => openExpiry({ id: Number(coupon.id) }),
                      disabled: isTrashed,
                      description: isTrashed ? reasons("trashed") : undefined,
                  },
                  {
                      id: "copy",
                      label: t("actions.copyCode"),
                      icon: <Copy aria-hidden="true" />,
                      onSelect: () => copy(coupon.code),
                  },
                  {
                      id: "delete",
                      label: t("actions.delete"),
                      icon: <Trash2 aria-hidden="true" />,
                      tone: "danger",
                      separatorBefore: true,
                      disabled: isTrashed,
                      description: isTrashed ? reasons("trashed") : undefined,
                      onSelect: () => setDeleting(coupon),
                  },
              ];

    const meta =
        coupon === null
            ? undefined
            : [
                  couponDiscountLabel(couponToForm(coupon), summaryFormat),
                  t("meta.uses", { count: coupon.usageCount }),
                  coupon.createdAt === null ? null : t("meta.created", { date: formatDate(coupon.createdAt, locale) }),
              ]
                  .filter((part) => part !== null)
                  .join(" · ");

    return (
        <RecordPage
            archetype="split"
            form={record}
            header={{
                title:
                    coupon === null ? (
                        t("titleNew")
                    ) : (
                        <bdi dir="ltr" className="font-medium font-mono">
                            {coupon.code}
                        </bdi>
                    ),
                back: { href: routes.coupons.list.generate(), label: t("backToList") },
                badges:
                    coupon === null ? undefined : (
                        <>
                            <StatusChip coupon={coupon} now={now} t={(key) => tList(`statusBadge.${key}`)} />
                            {isRunningLow(coupon.usageCount, coupon.usageLimitGlobal) && (
                                <StatusBadge tone="warning" dot={false}>
                                    {t("attention.runningLow")}
                                </StatusBadge>
                            )}
                        </>
                    ),
                subtitle: meta,
                overflow: overflow.length > 0 ? <RecordOverflowMenu items={overflow} /> : undefined,
                primaryAction: <RecordSaveButton label={coupon === null ? t("create") : t("save")} />,
            }}
            banner={isTrashed ? <RecordBanner tone="danger">{t("trashedBanner")}</RecordBanner> : undefined}
            lead={
                <fieldset disabled={isTrashed} className="contents">
                    <SummaryCard form={form} coupon={coupon} codeCheck={codeCheck} summaryFormat={summaryFormat} />
                </fieldset>
            }
            main={
                <fieldset disabled={isTrashed} className="contents">
                    {coupon !== null && <CouponStats coupon={coupon} />}
                    <DiscountCard form={form} />
                    <ConditionsCard form={form} />
                    <LimitsCard form={form} />
                    <ScheduleCard form={form} />
                    <NoteCard form={form} />
                    {coupon !== null && <RedemptionsCard coupon={coupon} />}
                </fieldset>
            }
        >
            {coupon !== null && duplicateMounted ? (
                <DuplicateCouponDialog
                    open={duplicateOpen}
                    onOpenChange={setDuplicateOpen}
                    sourceCoupon={coupon}
                    sourcePayload={couponCreatePayload(saved, editingLocale)}
                />
            ) : null}
            <couponTestSheet.Host />
            <couponExpirySheet.Host />
            <OverlayTarget target={deleting} identity={(row) => row.id}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => {
                            if (!next) setDeleting(null);
                        }}
                        title={tList("rowActions.deleteConfirm")}
                        description={<bdi dir="ltr">{row.code}</bdi>}
                        confirmLabel={tList("rowActions.delete")}
                        cancelLabel={tList("bulk.cancel")}
                        tone="danger"
                        onConfirm={async () => {
                            await runWithToast(
                                () => deleteMutation.mutateAsync(row.id),
                                { success: tList("feedback.deleted"), error: t("errors.deleteFailed") },
                                { rethrow: true },
                            );
                            await record.guard.leave(() => router.push(routes.coupons.list.generate()));
                        }}
                    />
                )}
            </OverlayTarget>
        </RecordPage>
    );
}

interface CardProps {
    form: UseFormReturn<CouponForm>;
}

/** The first server or validation message for a field. */
function errorOf(form: UseFormReturn<CouponForm>, name: FieldPath<CouponForm>): string | undefined {
    const error = form.getFieldState(name, form.formState).error;
    return typeof error?.message === "string" && error.message !== "" ? error.message : undefined;
}

/** Inputs bound through `Controller` share these: id, invalid state and the description link. */
function controlA11y(id: string, error: string | undefined, hint?: ReactNode) {
    return {
        id,
        "aria-invalid": error !== undefined || undefined,
        "aria-describedby": fieldDescribedBy(id, { error, hint }),
    };
}

function SummaryCard({
    form,
    coupon,
    codeCheck,
    summaryFormat,
}: CardProps & {
    coupon: AdminCoupon | null;
    codeCheck: { blocking: boolean; hint: string | undefined; tone: "muted" | "danger" | "success" };
    summaryFormat: CouponSummaryFormat;
}) {
    const t = useTranslations("Coupons.editor");
    const locale = useLocale() as Locale;
    const [now] = useState(Date.now);
    const values = useWatch({ control: form.control });
    const codeError = errorOf(form, "code") ?? (codeCheck.blocking ? codeCheck.hint : undefined);
    const hint = codeCheck.blocking ? undefined : codeCheck.hint;
    const sentence = couponSummary({ ...EMPTY_COUPON_FORM, ...values } as CouponForm, summaryFormat);

    return (
        <RecordCard title={t("cards.summary")}>
            <Field
                label={t("fields.code")}
                htmlFor="coupon-code"
                name="code"
                required
                error={codeError}
                hint={
                    hint === undefined ? undefined : (
                        <span className={codeCheck.tone === "success" ? "text-success" : undefined}>{hint}</span>
                    )
                }
            >
                <div className="flex items-center gap-1">
                    <Controller
                        control={form.control}
                        name="code"
                        rules={{ validate: (value) => (value.trim() === "" ? t("codeRequired") : true) }}
                        render={({ field }) => (
                            <Input
                                {...controlA11y("coupon-code", codeError, hint)}
                                // oxlint-disable-next-line jsx-a11y/no-autofocus -- a new coupon's code is the one field nothing can default, so /coupons/new starts there
                                autoFocus={coupon === null}
                                name={field.name}
                                ref={field.ref}
                                value={field.value}
                                onBlur={field.onBlur}
                                onChange={(event) => field.onChange(event.target.value.toUpperCase())}
                                dir="ltr"
                                autoComplete="off"
                                spellCheck={false}
                                className="min-w-0 flex-1 text-start font-mono"
                            />
                        )}
                    />
                    {coupon === null ? (
                        <IconButton
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={t("fields.generate")}
                            onClick={() => form.setValue("code", randomCode(), { shouldDirty: true })}
                        >
                            <RefreshCw aria-hidden="true" />
                        </IconButton>
                    ) : (
                        <CopyButton value={coupon.code} label={t("actions.copyCode")} className="size-7" />
                    )}
                </div>
            </Field>
            <p aria-live="polite" className="rounded-md bg-inset px-3 py-2.5 text-body text-foreground">
                {sentence}
            </p>
            <Field label={t("lead.status")} htmlFor="coupon-status" name="status">
                <Controller
                    control={form.control}
                    name="status"
                    render={({ field }) => (
                        <Select value={field.value} onValueChange={(next) => field.onChange(next as CouponForm["status"])}>
                            <SelectTrigger id="coupon-status">
                                <SelectValue>
                                    {(value) => (value === "active" ? t("lead.statusActive") : t("lead.statusDisabled"))}
                                </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="active">{t("lead.statusActive")}</SelectItem>
                                <SelectItem value="disabled">{t("lead.statusDisabled")}</SelectItem>
                            </SelectContent>
                        </Select>
                    )}
                />
            </Field>
            {coupon !== null && (
                <KeyValueList>
                    <KeyValue
                        label={t("lead.timeLeft")}
                        value={timeLeft(coupon, now, locale, t)}
                        title={coupon.expiresAt === null ? undefined : formatDate(coupon.expiresAt, locale)}
                    />
                    <KeyValue
                        label={t("lead.usage")}
                        value={
                            <span className="tabular-nums">
                                {coupon.usageLimitGlobal === null
                                    ? t("lead.usageUnlimited", { used: formatNumber(coupon.usageCount, locale) })
                                    : t("lead.usageOf", {
                                          used: formatNumber(coupon.usageCount, locale),
                                          limit: formatNumber(coupon.usageLimitGlobal, locale),
                                      })}
                            </span>
                        }
                    />
                    {coupon.createdAt !== null && (
                        <KeyValue label={t("lead.created")} value={formatDate(coupon.createdAt, locale)} />
                    )}
                </KeyValueList>
            )}
        </RecordCard>
    );
}

/** «۳ روز دیگر», «به پایان رسیده», «بدون تاریخ پایان», or «شروع ۲ روز دیگر» for a scheduled coupon. */
function timeLeft(coupon: AdminCoupon, now: number, locale: Locale, t: EditorT): string {
    if (coupon.startsAt !== null && new Date(coupon.startsAt).getTime() > now) {
        return t("lead.startsIn", { when: formatRelativeTime(coupon.startsAt, locale) });
    }
    if (coupon.expiresAt === null) return t("lead.noEnd");
    if (new Date(coupon.expiresAt).getTime() < now) return t("lead.ended");
    return formatRelativeTime(coupon.expiresAt, locale);
}

function CouponStats({ coupon }: { coupon: AdminCoupon }) {
    const t = useTranslations("Coupons.editor.stats");
    const locale = useLocale() as Locale;
    const last = coupon.lastRedeemedAt;
    return (
        <RecordStats
            items={[
                {
                    label: t("uses"),
                    value: formatNumber(coupon.usageCount, locale),
                    context: t("usesContext", { count: formatNumber(coupon.recentRedemptions7d, locale) }),
                },
                {
                    label: t("discountGiven"),
                    value: formatMoney(coupon.discountTotalMinor ?? 0, locale),
                    context: t("discountContext"),
                },
                {
                    label: t("revenue"),
                    value: formatMoney(coupon.revenueMinor ?? 0, locale),
                    context: t("revenueContext"),
                },
                {
                    label: t("lastUsed"),
                    value: last === null ? t("neverUsed") : formatRelativeTime(last, locale),
                    context: last === null ? t("neverUsedContext") : formatDate(last, locale),
                },
            ]}
        />
    );
}

type DiscountKind = "percent" | "fixed" | "free_shipping";

function kindOf(type: CouponDiscountType): DiscountKind {
    if (type === "fixed_cart" || type === "fixed_product") return "fixed";
    return type;
}

function DiscountCard({ form }: CardProps) {
    const t = useTranslations("Coupons.editor");
    const type = useWatch({ control: form.control, name: "discountType" });
    const kind = kindOf(type);
    const percentError = errorOf(form, "amountPercent");
    const amountError = errorOf(form, "amountMinor");

    return (
        <RecordCard title={t("cards.discount")}>
            <Controller
                control={form.control}
                name="discountType"
                render={({ field }) => (
                    <SegmentedControl
                        size="md"
                        aria-label={t("fields.discountType")}
                        value={kindOf(field.value)}
                        onValueChange={(next: DiscountKind) => {
                            if (next === kind) return;
                            field.onChange(next === "fixed" ? "fixed_cart" : next);
                        }}
                        className="grid w-full grid-cols-3 [&>[data-slot=segmented-control-item]]:justify-center"
                    >
                        <SegmentedControlItem value="percent">{t("fields.typePercent")}</SegmentedControlItem>
                        <SegmentedControlItem value="fixed">{t("fields.typeFixed")}</SegmentedControlItem>
                        <SegmentedControlItem value="free_shipping">{t("fields.typeFreeShipping")}</SegmentedControlItem>
                    </SegmentedControl>
                )}
            />
            {kind === "percent" && (
                <FieldGrid>
                    <Field
                        label={t("fields.amountPercent")}
                        htmlFor="coupon-percent"
                        name="amountPercent"
                        required
                        error={percentError}
                    >
                        <Controller
                            control={form.control}
                            name="amountPercent"
                            rules={{
                                validate: (value) => {
                                    const n = Number(value);
                                    if (value.trim() === "" || !Number.isFinite(n) || n <= 0 || n > 100)
                                        return t("fields.amountPercent");
                                    return true;
                                },
                            }}
                            render={({ field }) => (
                                <NumberField
                                    {...controlA11y("coupon-percent", percentError)}
                                    value={field.value === "" ? null : Number(field.value)}
                                    onValueChange={(next) => field.onChange(next === null ? "" : String(next))}
                                    nullable
                                    min={0}
                                    max={100}
                                    step={0.5}
                                    suffix="٪"
                                />
                            )}
                        />
                    </Field>
                </FieldGrid>
            )}
            {kind === "fixed" && (
                <FieldGrid>
                    <Field
                        label={t("fields.amountMinor")}
                        htmlFor="coupon-amount"
                        name="amountMinor"
                        required
                        error={amountError}
                    >
                        <Controller
                            control={form.control}
                            name="amountMinor"
                            rules={{
                                validate: (value) => (value.trim() === "" || Number(value) <= 0 ? t("fields.amountMinor") : true),
                            }}
                            render={({ field }) => (
                                <MoneyInput
                                    {...controlA11y("coupon-amount", amountError)}
                                    valueMinor={field.value === "" ? null : Number(field.value)}
                                    onChangeMinor={(next) => field.onChange(next === null ? "" : String(next))}
                                    nullable
                                />
                            )}
                        />
                    </Field>
                    <Field label={t("fields.appliesTo")} htmlFor="coupon-applies" name="discountType">
                        <Controller
                            control={form.control}
                            name="discountType"
                            render={({ field }) => (
                                <Select value={field.value} onValueChange={(next) => field.onChange(next as CouponDiscountType)}>
                                    <SelectTrigger id="coupon-applies">
                                        <SelectValue>
                                            {(value) =>
                                                value === "fixed_product" ? t("fields.appliesProduct") : t("fields.appliesCart")
                                            }
                                        </SelectValue>
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="fixed_cart">{t("fields.appliesCart")}</SelectItem>
                                        <SelectItem value="fixed_product">{t("fields.appliesProduct")}</SelectItem>
                                    </SelectContent>
                                </Select>
                            )}
                        />
                    </Field>
                </FieldGrid>
            )}
            {kind === "free_shipping" ? (
                <p className="text-muted-foreground text-ui">{t("fields.freeShippingOnly")}</p>
            ) : (
                <SwitchRow
                    form={form}
                    name="freeShipping"
                    id="coupon-free-shipping"
                    label={t("fields.freeShipping")}
                    hint={t("fields.freeShippingHint")}
                />
            )}
        </RecordCard>
    );
}

/** A boolean form field as a `SettingRow` (the switch beside its label). */
function SwitchRow({
    form,
    name,
    id,
    label,
    hint,
}: CardProps & { name: "freeShipping" | "excludeSaleItems" | "individualUse"; id: string; label: string; hint: string }) {
    return (
        <Controller
            control={form.control}
            name={name}
            render={({ field }) => (
                <SettingRow
                    htmlFor={id}
                    label={label}
                    hint={hint}
                    control={
                        <Switch id={id} checked={field.value} onCheckedChange={field.onChange} aria-describedby={`${id}-hint`} />
                    }
                />
            )}
        />
    );
}

/** A nullable whole-number field («نامحدود» when empty) bound to a string form value. */
function CountField({
    form,
    name,
    id,
    label,
    placeholder,
    hint,
}: CardProps & {
    name: "usageLimitGlobal" | "usageLimitPerUser" | "limitUsageToXItems";
    id: string;
    label: string;
    placeholder: string;
    hint?: string;
}) {
    const error = errorOf(form, name);
    return (
        <Field label={label} htmlFor={id} name={name} error={error} hint={hint}>
            <Controller
                control={form.control}
                name={name}
                render={({ field }) => (
                    <NumberField
                        {...controlA11y(id, error, hint)}
                        value={field.value === "" ? null : Number(field.value)}
                        onValueChange={(next) => field.onChange(next === null ? "" : String(Math.max(0, Math.trunc(next))))}
                        nullable
                        min={0}
                        step={1}
                        placeholder={placeholder}
                    />
                )}
            />
        </Field>
    );
}

/** A nullable money field bound to a BASE-minor string form value. */
function AmountField({
    form,
    name,
    id,
    label,
}: CardProps & { name: "minimumAmount" | "maximumAmount"; id: string; label: string }) {
    const t = useTranslations("Coupons.editor.fields");
    const error = errorOf(form, name);
    return (
        <Field label={label} htmlFor={id} name={name} error={error}>
            <Controller
                control={form.control}
                name={name}
                render={({ field }) => (
                    <MoneyInput
                        {...controlA11y(id, error)}
                        valueMinor={field.value === "" ? null : Number(field.value)}
                        onChangeMinor={(next) => field.onChange(next === null ? "" : String(next))}
                        nullable
                        placeholder={t("noLimit")}
                    />
                )}
            />
        </Field>
    );
}

/** «همه», «۳ مورد», «همه به‌جز ۲ مورد» or «۳ مورد · ۱ مستثنی» for an include / exclude set. */
function scopeSummary(value: IncludeExcludeValue, t: EditorT): string {
    const include = value.include.length;
    const exclude = value.exclude.length;
    if (include === 0 && exclude === 0) return t("fields.scopeAll");
    if (include === 0) return t("fields.scopeExcludeOnly", { count: exclude });
    if (exclude === 0) return t("fields.scopeInclude", { count: include });
    return t("fields.scopeIncludeExclude", { include, exclude });
}

function ScopeDisclosure({
    form,
    name,
    label,
    hint,
    renderPicker,
}: CardProps & {
    name: "productConstraints" | "categoryConstraints" | "brandConstraints";
    label: string;
    hint: string;
    renderPicker: (ids: number[], setIds: (next: number[]) => void, mode: "include" | "exclude") => ReactNode;
}) {
    const t = useTranslations("Coupons.editor");
    const value = useWatch({ control: form.control, name });
    return (
        <div data-field={name}>
            <Disclosure label={label} summary={scopeSummary(value, t)}>
                <Controller
                    control={form.control}
                    name={name}
                    render={({ field }) => (
                        <IncludeExcludePicker
                            value={field.value}
                            onChange={field.onChange}
                            labels={{ includeTab: t("pickers.includeTab"), excludeTab: t("pickers.excludeTab"), hint }}
                            renderPicker={(ids, setIds, mode) => renderPicker(ids, setIds, mode)}
                        />
                    )}
                />
            </Disclosure>
        </div>
    );
}

function EmailsDisclosure({ form }: CardProps) {
    const t = useTranslations("Coupons.editor");
    const reasons = useTranslations("Common.reasons");
    const emails = useWatch({ control: form.control, name: "emailRestrictions" });
    const [draft, setDraft] = useState("");
    const error = errorOf(form, "emailRestrictions");
    const add = () => {
        const next = draft.trim();
        if (next === "" || emails.includes(next)) return;
        form.setValue("emailRestrictions", [...emails, next], { shouldDirty: true });
        setDraft("");
    };
    return (
        <div data-field="emailRestrictions">
            <Disclosure
                label={t("fields.emails")}
                summary={emails.length === 0 ? t("fields.emailsAny") : t("fields.emailsCount", { count: emails.length })}
            >
                <p className="text-meta text-muted-foreground">
                    {t.rich("fields.emailsHint", { bdi: (chunks) => <bdi dir="ltr">{chunks}</bdi> })}
                </p>
                {emails.length > 0 && (
                    <ul className="flex flex-wrap gap-1.5">
                        {emails.map((email) => (
                            <li
                                key={email}
                                className="inline-flex h-6 items-center gap-1 rounded-md bg-muted ps-2 pe-0.5 text-meta"
                            >
                                <bdi dir="ltr" className="text-foreground">
                                    {email}
                                </bdi>
                                <button
                                    type="button"
                                    aria-label={t("fields.emailsRemove", { email })}
                                    onClick={() =>
                                        form.setValue(
                                            "emailRestrictions",
                                            emails.filter((existing) => existing !== email),
                                            { shouldDirty: true },
                                        )
                                    }
                                    className="grid size-5 place-items-center rounded-sm text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                                >
                                    <X className="size-3" aria-hidden="true" />
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
                <div className="flex max-w-md items-center gap-2">
                    <label htmlFor="coupon-email-draft" className="sr-only">
                        {t("fields.emailsInput")}
                    </label>
                    <Input
                        id="coupon-email-draft"
                        value={draft}
                        onChange={(event) => setDraft(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === "Enter") {
                                event.preventDefault();
                                add();
                            }
                        }}
                        placeholder="name@example.com"
                        dir="ltr"
                        type="email"
                        aria-invalid={error !== undefined || undefined}
                    />
                    <Button
                        type="button"
                        onClick={add}
                        disabledReason={draft.trim() === "" ? reasons("emailRequired") : undefined}
                    >
                        {t("fields.emailsAdd")}
                    </Button>
                </div>
                {error !== undefined && <p className="text-danger text-meta">{error}</p>}
            </Disclosure>
        </div>
    );
}

function ConditionsCard({ form }: CardProps) {
    const t = useTranslations("Coupons.editor");
    return (
        <RecordCard title={t("cards.conditions")}>
            <FieldGrid>
                <AmountField form={form} name="minimumAmount" id="coupon-min" label={t("fields.minimumAmount")} />
                <AmountField form={form} name="maximumAmount" id="coupon-max" label={t("fields.maximumAmount")} />
                <CountField
                    form={form}
                    name="limitUsageToXItems"
                    id="coupon-x-items"
                    label={t("fields.limitUsageToXItems")}
                    placeholder={t("fields.allItems")}
                    hint={t("fields.limitUsageToXItemsHint")}
                />
            </FieldGrid>
            <div className="flex flex-col divide-y divide-border-subtle border-border-subtle border-y [&>*]:py-1.5">
                <ScopeDisclosure
                    form={form}
                    name="productConstraints"
                    label={t("fields.products")}
                    hint={t("pickers.productHint")}
                    renderPicker={(ids, setIds) => (
                        <ProductPicker
                            value={ids}
                            onChange={setIds}
                            placeholder={t("pickers.addProduct")}
                            aria-label={t("fields.products")}
                        />
                    )}
                />
                <ScopeDisclosure
                    form={form}
                    name="categoryConstraints"
                    label={t("fields.categories")}
                    hint={t("pickers.categoryHint")}
                    renderPicker={(ids, setIds, mode) => (
                        <CategoryField
                            label={t(mode === "include" ? "pickers.includeTab" : "pickers.excludeTab")}
                            value={ids}
                            onChange={setIds}
                            emptyHint={null}
                            creatable={false}
                        />
                    )}
                />
                <ScopeDisclosure
                    form={form}
                    name="brandConstraints"
                    label={t("fields.brands")}
                    hint={t("pickers.brandHint")}
                    renderPicker={(ids, setIds, mode) => (
                        <BrandField
                            label={t(mode === "include" ? "pickers.includeTab" : "pickers.excludeTab")}
                            value={ids}
                            onChange={setIds}
                            emptyHint={null}
                            creatable={false}
                        />
                    )}
                />
                <EmailsDisclosure form={form} />
            </div>
            <SettingRowGroup>
                <SwitchRow
                    form={form}
                    name="excludeSaleItems"
                    id="coupon-exclude-sale"
                    label={t("fields.excludeSaleItems")}
                    hint={t("fields.excludeSaleItemsHint")}
                />
                <SwitchRow
                    form={form}
                    name="individualUse"
                    id="coupon-individual"
                    label={t("fields.individualUse")}
                    hint={t("fields.individualUseHint")}
                />
            </SettingRowGroup>
        </RecordCard>
    );
}

function LimitsCard({ form }: CardProps) {
    const t = useTranslations("Coupons.editor");
    return (
        <RecordCard title={t("cards.limits")}>
            <FieldGrid>
                <CountField
                    form={form}
                    name="usageLimitGlobal"
                    id="coupon-limit-total"
                    label={t("fields.usageLimitGlobal")}
                    placeholder={t("fields.unlimited")}
                />
                <CountField
                    form={form}
                    name="usageLimitPerUser"
                    id="coupon-limit-user"
                    label={t("fields.usageLimitPerUser")}
                    placeholder={t("fields.unlimited")}
                />
            </FieldGrid>
        </RecordCard>
    );
}

function ScheduleCard({ form }: CardProps) {
    const t = useTranslations("Coupons.editor");
    const startsError = errorOf(form, "startsAt");
    const expiresError = errorOf(form, "expiresAt");
    return (
        <RecordCard title={t("cards.schedule")}>
            <FieldGrid>
                <Field
                    label={t("fields.startsAt")}
                    htmlFor="coupon-starts"
                    name="startsAt"
                    hint={t("fields.startsAtHint")}
                    error={startsError}
                >
                    <Controller
                        control={form.control}
                        name="startsAt"
                        render={({ field }) => (
                            <IsoDateField
                                id="coupon-starts"
                                value={field.value}
                                onChange={field.onChange}
                                aria-invalid={startsError !== undefined || undefined}
                                aria-describedby={fieldDescribedBy("coupon-starts", {
                                    error: startsError,
                                    hint: t("fields.startsAtHint"),
                                })}
                            />
                        )}
                    />
                </Field>
                <Field
                    label={t("fields.expiresAt")}
                    htmlFor="coupon-expires"
                    name="expiresAt"
                    hint={t("fields.expiresAtHint")}
                    error={expiresError}
                >
                    <Controller
                        control={form.control}
                        name="expiresAt"
                        rules={{
                            validate: (value, all) =>
                                value === "" || all.startsAt === "" || value >= all.startsAt ? true : t("fields.expiresAt"),
                        }}
                        render={({ field }) => (
                            <IsoDateField
                                id="coupon-expires"
                                value={field.value}
                                onChange={field.onChange}
                                aria-invalid={expiresError !== undefined || undefined}
                                aria-describedby={fieldDescribedBy("coupon-expires", {
                                    error: expiresError,
                                    hint: t("fields.expiresAtHint"),
                                })}
                            />
                        )}
                    />
                </Field>
            </FieldGrid>
        </RecordCard>
    );
}

function NoteCard({ form }: CardProps) {
    const t = useTranslations("Coupons.editor");
    const { editingLocale } = useEditingLocale();
    const textProps = useLocalizedControlProps();
    const name = localizedName("description", editingLocale) as FieldPath<CouponForm>;
    const error = errorOf(form, "description") ?? errorOf(form, name);
    return (
        <RecordCard title={t("cards.note")}>
            <Field
                label={t("fields.description")}
                htmlFor="coupon-note"
                name="description"
                hint={t("fields.descriptionHint")}
                error={error}
            >
                <Textarea
                    {...form.register(name)}
                    {...controlA11y("coupon-note", error, t("fields.descriptionHint"))}
                    {...textProps}
                    rows={3}
                />
            </Field>
        </RecordCard>
    );
}

function RedemptionsCard({ coupon }: { coupon: AdminCoupon }) {
    const t = useTranslations("Coupons.editor");
    const locale = useLocale() as Locale;
    const { data, isPending } = useCouponRedemptions(coupon.id, 1, 10);
    const rows: CouponRedemptionRow[] = data?.data ?? [];
    const total = data?.meta?.total ?? rows.length;
    return (
        <RecordCard
            title={t("cards.redemptions")}
            action={
                total > 0 ? (
                    <Button
                        variant="ghost"
                        size="sm"
                        render={
                            <Link
                                href={
                                    routes.orders.list.generate(undefined, {
                                        filter: [scopeFilter("coupon_id", coupon.id)],
                                    }) as never
                                }
                            />
                        }
                    >
                        {t("redemptions.all")}
                    </Button>
                ) : undefined
            }
            bodyClassName={rows.length > 0 ? "py-1" : undefined}
        >
            {isPending ? (
                <p className="text-muted-foreground text-ui">…</p>
            ) : rows.length === 0 ? (
                <EmptyState
                    illustration="coupons"
                    title={t("redemptions.empty")}
                    description={t("redemptions.emptyDescription")}
                />
            ) : (
                <ul className="flex flex-col divide-y divide-border-subtle">
                    {rows.map((row) => (
                        <RedemptionRow key={row.id} row={row} locale={locale} />
                    ))}
                </ul>
            )}
        </RecordCard>
    );
}

function RedemptionRow({ row, locale }: { row: CouponRedemptionRow; locale: Locale }) {
    const t = useTranslations("Coupons.editor.redemptions");
    const who = row.customer_name ?? row.email_snapshot ?? t("guest");
    return (
        <li className="flex items-center gap-3 py-2.5">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <Link
                    href={routes.orders.detail.generate({ id: row.order_id }) as never}
                    className="w-fit font-medium text-foreground text-ui hover:underline"
                >
                    {t("order", { number: formatOrderNumber(row.order_number ?? row.order_id, locale) })}
                </Link>
                <span className="truncate text-meta text-muted-foreground">
                    {row.customer_name === null && row.email_snapshot !== null ? <bdi dir="ltr">{who}</bdi> : who}
                </span>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-0.5 text-end">
                <span className="text-foreground text-ui tabular-nums">
                    {row.discount_minor === null ? "—" : t("discount", { amount: formatMoney(row.discount_minor, locale) })}
                </span>
                {row.redeemed_at !== null && (
                    <time
                        dateTime={row.redeemed_at}
                        title={formatDate(row.redeemed_at, locale)}
                        className="text-meta text-muted-foreground"
                    >
                        {formatRelativeTime(row.redeemed_at, locale)}
                    </time>
                )}
            </div>
        </li>
    );
}

"use client";

import { OverlayTarget, SegmentedControl, SegmentedControlItem } from "@raayti/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { ConsoleSelect } from "#/components/ConsoleSelect";
import { DateInput } from "#/components/DateInput";
import { Money } from "#/components/Money";
import { MoneyInput } from "#/components/MoneyInput";
import { type PillTone, StatusPill } from "#/components/StatusPill";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { Dialog } from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Radio, RadioGroup } from "#/components/ui/radio-group";
import { Skeleton } from "#/components/ui/skeleton";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { Calendar, Pencil, RotateCcw, TriangleAlert, X } from "#/icons";
import { fieldErrors, serverMessage } from "#/lib/errors";
import { addCalendarDays, billingTodayIso, formatCalendarDate, formatMoneyExact } from "#/lib/format";
import { type SubscriptionInput, usePlans, useSubscription, useSubscriptionAction, useUpdateSubscription } from "#/lib/queries";
import { useSettleMutation } from "#/lib/queries/use-settle-mutation";
import { SheetFrame, SheetLoading, SheetNotFound, useCloseSheet } from "#/lib/sheets";
import type { BillingCycle, Subscription } from "#/lib/types";

import { subscriptionSheet } from "./subscription-sheet-definition";

/** Subscription status → pill tone (text always accompanies the colour). */
export function subscriptionStatusTone(status: string): PillTone {
    if (status === "active") return "success";
    if (status === "trialing") return "info";
    if (status === "past_due") return "warning";
    return "neutral";
}

type Dialogs = "cancel" | "trial" | "reactivate" | null;

/**
 * Shop detail → Billing tab → Subscription card (§6.4): plan, cycle, effective price, status,
 * period, next invoice, trial, pending change, billing contact and the auto-invoice switch
 * (settle-then-persist). Actions open an always-mounted sheet / dialogs driven by `open`.
 */
export function SubscriptionCard({ tenantId, shopArchived }: { tenantId: number; shopArchived: boolean }) {
    const t = useTranslations("Subscriptions");
    const tc = useTranslations("Common");
    const locale = useLocale();
    const subscription = useSubscription(tenantId);
    const [dialog, setDialog] = useState<Dialogs>(null);
    const open = (next: Dialogs) => setDialog(next);
    /** «ویرایش» is the `?sheets=billing.subscription~<tenantId>` layer (Back closes it, a reload reopens it). */
    const openEdit = subscriptionSheet.useOpen();

    if (subscription.isPending) return <Skeleton className="h-48 w-full rounded-lg" />;
    if (subscription.isError || !subscription.data) {
        return (
            <Card title={t("title")}>
                <div className="flex items-center gap-2 text-muted-foreground text-sm">
                    <TriangleAlert className="size-4" aria-hidden="true" />
                    {tc("error")}
                    <Button variant="outline" size="sm" onClick={() => subscription.refetch()}>
                        {tc("retry")}
                    </Button>
                </div>
            </Card>
        );
    }
    const sub = subscription.data;
    const canceled = sub.status === "canceled";

    return (
        <>
            <Card
                title={
                    <span className="flex items-center gap-2">
                        {t("title")}
                        <StatusPill tone={subscriptionStatusTone(sub.status)}>{t(`status_${sub.status}`)}</StatusPill>
                        {sub.cancel_at_period_end ? <StatusPill tone="warning">{t("cancelingPill")}</StatusPill> : null}
                    </span>
                }
                action={
                    <div className="flex flex-wrap gap-1.5">
                        <Button size="sm" variant="outline" onClick={() => openEdit({ id: tenantId })}>
                            <Pencil className="size-3.5" aria-hidden="true" />
                            {t("edit")}
                        </Button>
                        {sub.status === "trialing" ? (
                            <Button size="sm" variant="outline" onClick={() => open("trial")}>
                                <Calendar className="size-3.5" aria-hidden="true" />
                                {t("extendTrial")}
                            </Button>
                        ) : null}
                        {canceled || sub.cancel_at_period_end ? (
                            <Button
                                size="sm"
                                variant="outline"
                                disabled={canceled && shopArchived}
                                onClick={() => open("reactivate")}
                            >
                                <RotateCcw className="size-3.5" aria-hidden="true" />
                                {t("reactivate")}
                            </Button>
                        ) : (
                            <Button size="sm" variant="outline" tone="danger" onClick={() => open("cancel")}>
                                <X className="size-3.5" aria-hidden="true" />
                                {t("cancel")}
                            </Button>
                        )}
                    </div>
                }
            >
                <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                    <Item label={t("plan")}>
                        {sub.plan.name} · {t(`cycle_${sub.billing_cycle}`)}
                    </Item>
                    <Item label={t("price")}>
                        <Money value={sub.effective_price} />
                        {sub.price_override !== null ? (
                            <span className="ms-1.5 rounded bg-info-subtle px-1.5 py-0.5 text-info text-xs">{t("custom")}</span>
                        ) : null}
                    </Item>
                    <Item label={t("period")}>
                        {formatCalendarDate(sub.current_period_start, locale)} –{" "}
                        {formatCalendarDate(sub.current_period_end, locale)}
                    </Item>
                    <Item label={t("nextInvoice")}>
                        {sub.next_invoice_on ? formatCalendarDate(sub.next_invoice_on, locale) : "—"}
                    </Item>
                    {sub.trial_ends_at ? (
                        <Item label={t("trialEnds")}>{formatCalendarDate(sub.trial_ends_at, locale)}</Item>
                    ) : null}
                    {sub.pending_plan || sub.pending_billing_cycle ? (
                        <Item label={t("pending")}>
                            {t("pendingValue", {
                                plan: (sub.pending_plan ?? sub.plan).name,
                                cycle: t(`cycle_${(sub.pending_billing_cycle ?? sub.billing_cycle) as BillingCycle}`),
                            })}
                        </Item>
                    ) : null}
                    <Item label={t("contact")}>
                        {sub.billing_email ? (
                            <span dir="ltr" className="font-mono text-xs">
                                {sub.billing_email}
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1 text-warning">
                                <TriangleAlert className="size-3.5" aria-hidden="true" />
                                {t("noEmail")}
                            </span>
                        )}
                        {sub.billing_name ? <span className="ms-1.5 text-muted-foreground">{sub.billing_name}</span> : null}
                    </Item>
                    <Item label={t("autoInvoice")}>
                        <AutoInvoiceSwitch tenantId={tenantId} sub={sub} />
                    </Item>
                </dl>
                {!sub.auto_invoice && !canceled ? (
                    <p className="mt-3 text-muted-foreground text-xs">{t("autoInvoiceOffHint")}</p>
                ) : null}
            </Card>

            <subscriptionSheet.Host tenantId={tenantId} sub={sub} />
            <OverlayTarget target={dialog === "cancel" ? sub : null}>
                {(shown, { open: isOpen }) => (
                    <CancelDialog
                        tenantId={tenantId}
                        sub={shown}
                        open={isOpen}
                        onOpenChange={(o) => setDialog(o ? "cancel" : null)}
                    />
                )}
            </OverlayTarget>
            <OverlayTarget target={dialog === "trial" ? sub : null}>
                {(shown, { open: isOpen }) => (
                    <ExtendTrialDialog
                        tenantId={tenantId}
                        sub={shown}
                        open={isOpen}
                        onOpenChange={(o) => setDialog(o ? "trial" : null)}
                    />
                )}
            </OverlayTarget>
            <OverlayTarget target={dialog === "reactivate" ? sub : null}>
                {(shown, { open: isOpen }) => (
                    <ReactivateDialog
                        tenantId={tenantId}
                        sub={shown}
                        open={isOpen}
                        onOpenChange={(o) => setDialog(o ? "reactivate" : null)}
                    />
                )}
            </OverlayTarget>
        </>
    );
}

function Item({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground text-xs">{label}</dt>
            <dd className="flex flex-wrap items-center">{children}</dd>
        </div>
    );
}

/** The one conversational control here: flips settle for 1.2s before a single PATCH. */
function AutoInvoiceSwitch({ tenantId, sub }: { tenantId: number; sub: Subscription }) {
    const t = useTranslations("Subscriptions");
    const update = useUpdateSubscription(tenantId);
    const settle = useSettleMutation({
        committedValue: sub.auto_invoice,
        mutate: (next: boolean) => update.mutateAsync({ auto_invoice: next }),
    });
    return (
        <Switch
            aria-label={t("autoInvoice")}
            checked={settle.pending}
            disabled={sub.status === "canceled"}
            onCheckedChange={(next) => settle.setPending(next)}
            aria-busy={settle.isSaving}
        />
    );
}

/**
 * Content of the `?sheets=billing.subscription~<tenantId>` layer, mounted by the shop's subscription
 * card with the subscription it shows (another shop's id renders the not-found state).
 */
export function EditSubscriptionSheet({ tenantId, sub }: { tenantId: number; sub: Subscription | undefined }): ReactNode {
    const target = subscriptionSheet.useParams();
    if (target === null || target.id !== tenantId) return <SheetNotFound />;
    if (sub === undefined) return <SheetLoading />;
    return <EditSubscriptionForm tenantId={tenantId} sub={sub} />;
}

function EditSubscriptionForm({ tenantId, sub }: { tenantId: number; sub: Subscription }) {
    const closeSheet = useCloseSheet();
    const onOpenChange = (_open: false) => closeSheet({ discard: true });
    const t = useTranslations("Subscriptions");
    const tc = useTranslations("Common");
    const locale = useLocale();
    const plans = usePlans();
    const update = useUpdateSubscription(tenantId, { inline: true });
    const [planId, setPlanId] = useState(String(sub.pending_plan?.id ?? sub.plan.id));
    const [cycle, setCycle] = useState<BillingCycle>((sub.pending_billing_cycle ?? sub.billing_cycle) as BillingCycle);
    const [effective, setEffective] = useState<"now" | "next_period">("next_period");
    const [useCustom, setUseCustom] = useState(sub.price_override !== null);
    const [price, setPrice] = useState(sub.price_override ?? sub.effective_price);
    const [email, setEmail] = useState(sub.billing_email ?? "");
    const [name, setName] = useState(sub.billing_name ?? "");
    const [phone, setPhone] = useState(sub.billing_phone ?? "");
    const [notes, setNotes] = useState(sub.notes ?? "");
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [formError, setFormError] = useState<string | null>(null);

    const options = (plans.data ?? []).map((p) => ({ value: String(p.id), label: p.name }));
    if (!options.some((o) => o.value === String(sub.plan.id)))
        options.unshift({ value: String(sub.plan.id), label: sub.plan.name });
    const selected = plans.data?.find((p) => String(p.id) === planId);
    const listPrice = selected ? (cycle === "yearly" ? selected.yearly_price : selected.monthly_price) : sub.effective_price;

    const input: SubscriptionInput = {};
    const currentPlanTarget = String(sub.pending_plan?.id ?? sub.plan.id);
    const currentCycleTarget = sub.pending_billing_cycle ?? sub.billing_cycle;
    if (
        planId !== currentPlanTarget ||
        cycle !== currentCycleTarget ||
        (effective === "now" && (sub.pending_plan || sub.pending_billing_cycle))
    ) {
        input.plan_id = Number(planId);
        input.billing_cycle = cycle;
        input.effective = effective;
    }
    const nextOverride = useCustom ? price : null;
    if (nextOverride !== sub.price_override) input.price_override = nextOverride;
    const norm = (v: string) => (v.trim() === "" ? null : v.trim());
    if (norm(email) !== sub.billing_email) input.billing_email = norm(email);
    if (norm(name) !== sub.billing_name) input.billing_name = norm(name);
    if (norm(phone) !== sub.billing_phone) input.billing_phone = norm(phone);
    if (norm(notes) !== sub.notes) input.notes = norm(notes);
    const dirty = Object.keys(input).length > 0;

    function save() {
        setFormError(null);
        update.mutate(input, {
            onSuccess: (res) => {
                toast.add({ title: t("saved"), data: { tone: "success" } });
                if (res.hint === "consider_manual_invoice")
                    toast.add({ title: t("hintManualInvoice"), data: { tone: "warning" } });
                onOpenChange(false);
            },
            onError: (err) => {
                const fields = fieldErrors(err);
                setErrors(fields);
                if (Object.keys(fields).length === 0) setFormError(serverMessage(err) ?? tc("error"));
            },
        });
    }

    return (
        <SheetFrame
            title={t("editTitle")}
            footer={
                <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={() => onOpenChange(false)}>
                        {tc("cancel")}
                    </Button>
                    <Button disabled={!dirty} isLoading={update.isPending} onClick={save}>
                        {tc("save")}
                    </Button>
                </div>
            }
        >
            <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                    <Label>{t("plan")}</Label>
                    <ConsoleSelect ariaLabel={t("plan")} value={planId} onValueChange={setPlanId} options={options} />
                    {errors.plan_id ? <span className="text-danger text-xs">{errors.plan_id}</span> : null}
                </div>
                <div className="flex flex-col gap-1.5">
                    <Label>{t("cycle")}</Label>
                    <SegmentedControl aria-label={t("cycle")} size="md" value={cycle} onValueChange={setCycle}>
                        <SegmentedControlItem value="monthly">{t("cycle_monthly")}</SegmentedControlItem>
                        <SegmentedControlItem value="yearly">{t("cycle_yearly")}</SegmentedControlItem>
                    </SegmentedControl>
                </div>
                <fieldset className="flex flex-col gap-2">
                    <legend className="mb-1 font-medium text-sm">{t("effective")}</legend>
                    <RadioGroup
                        value={effective}
                        onValueChange={(v) => setEffective(v as "now" | "next_period")}
                        className="flex flex-col gap-1.5"
                    >
                        <label className="flex items-center gap-2 text-sm">
                            <Radio value="next_period" />
                            {t("effectiveNext", { date: formatCalendarDate(sub.current_period_end, locale) })}
                        </label>
                        <label className="flex items-center gap-2 text-sm">
                            <Radio value="now" />
                            {t("effectiveNow")}
                        </label>
                    </RadioGroup>
                    {effective === "now" ? <p className="text-muted-foreground text-xs">{t("effectiveNowHint")}</p> : null}
                </fieldset>
                <div className="flex flex-col gap-1.5">
                    <label className="flex items-center justify-between gap-2 text-sm">
                        <span className="font-medium">{t("customPrice")}</span>
                        <Switch
                            checked={useCustom}
                            onCheckedChange={(v) => {
                                setUseCustom(v);
                                if (v) setPrice(listPrice);
                            }}
                        />
                    </label>
                    {useCustom ? (
                        <MoneyInput value={price} onValueChange={setPrice} invalid={Boolean(errors.price_override)} />
                    ) : (
                        <p className="text-muted-foreground text-xs">
                            {t("listPrice", { price: formatMoneyExact(listPrice, locale) })}
                        </p>
                    )}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="sub-email">{t("billingEmail")}</Label>
                        <Input
                            id="sub-email"
                            type="email"
                            dir="ltr"
                            value={email}
                            aria-invalid={Boolean(errors.billing_email)}
                            onChange={(e) => setEmail(e.target.value)}
                        />
                        {errors.billing_email ? <span className="text-danger text-xs">{errors.billing_email}</span> : null}
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="sub-phone">{t("billingPhone")}</Label>
                        <Input id="sub-phone" type="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} />
                    </div>
                    <div className="flex flex-col gap-1.5 sm:col-span-2">
                        <Label htmlFor="sub-name">{t("billingName")}</Label>
                        <Input id="sub-name" value={name} onChange={(e) => setName(e.target.value)} />
                    </div>
                </div>
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="sub-notes">{t("notes")}</Label>
                    <Textarea id="sub-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
                </div>
                {formError ? (
                    <p role="alert" className="text-danger text-sm">
                        {formError}
                    </p>
                ) : null}
            </div>
        </SheetFrame>
    );
}

function DialogFooter({
    onCancel,
    onConfirm,
    label,
    disabled,
    pending,
    danger,
}: {
    onCancel: () => void;
    onConfirm: () => void;
    label: string;
    disabled: boolean;
    pending: boolean;
    danger?: boolean;
}) {
    const tc = useTranslations("Common");
    return (
        <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={pending} onClick={onCancel}>
                {tc("cancel")}
            </Button>
            <Button
                variant="primary"
                tone={danger ? "danger" : undefined}
                disabled={disabled}
                isLoading={pending}
                onClick={onConfirm}
            >
                {label}
            </Button>
        </div>
    );
}

function CancelDialog({
    tenantId,
    sub,
    open,
    onOpenChange,
}: {
    tenantId: number;
    sub: Subscription;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const t = useTranslations("Subscriptions");
    const tc = useTranslations("Common");
    const locale = useLocale();
    const action = useSubscriptionAction(tenantId);
    const [atEnd, setAtEnd] = useState(true);
    const [reason, setReason] = useState("");
    const [error, setError] = useState<string | null>(null);
    const submit = () =>
        action.mutate(
            { action: "cancel", at_period_end: atEnd, reason: reason.trim() },
            {
                onSuccess: () => {
                    toast.add({ title: t("canceled"), data: { tone: "success" } });
                    onOpenChange(false);
                },
                onError: (err) => setError(serverMessage(err) ?? tc("error")),
            },
        );
    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
            title={t("cancelTitle")}
            footer={
                <DialogFooter
                    onCancel={() => onOpenChange(false)}
                    onConfirm={submit}
                    label={t("cancelConfirm")}
                    disabled={reason.trim().length < 3}
                    pending={action.isPending}
                    danger
                />
            }
        >
            <div className="flex flex-col gap-4">
                <RadioGroup
                    value={atEnd ? "end" : "now"}
                    onValueChange={(v) => setAtEnd(v === "end")}
                    className="flex flex-col gap-1.5"
                >
                    <label className="flex items-center gap-2 text-sm">
                        <Radio value="end" />
                        {t("cancelAtEnd", { date: formatCalendarDate(sub.current_period_end, locale) })}
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                        <Radio value="now" />
                        {t("cancelNow")}
                    </label>
                </RadioGroup>
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="cancel-reason">{t("reason")}</Label>
                    <Textarea
                        id="cancel-reason"
                        rows={3}
                        maxLength={500}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                    />
                </div>
                {error ? (
                    <p role="alert" className="text-danger text-sm">
                        {error}
                    </p>
                ) : null}
            </div>
        </Dialog>
    );
}

function ExtendTrialDialog({
    tenantId,
    sub,
    open,
    onOpenChange,
}: {
    tenantId: number;
    sub: Subscription;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const t = useTranslations("Subscriptions");
    const tc = useTranslations("Common");
    const action = useSubscriptionAction(tenantId);
    const today = billingTodayIso();
    const min = addCalendarDays(today, 1);
    const max = addCalendarDays(today, 90);
    const [until, setUntil] = useState(
        sub.trial_ends_at && sub.trial_ends_at > today ? addCalendarDays(sub.trial_ends_at, 7) : addCalendarDays(today, 14),
    );
    const [error, setError] = useState<string | null>(null);
    const valid = until >= min && until <= max;
    const submit = () =>
        action.mutate(
            { action: "extend-trial", until },
            {
                onSuccess: () => {
                    toast.add({ title: t("trialExtended"), data: { tone: "success" } });
                    onOpenChange(false);
                },
                onError: (err) => setError(serverMessage(err) ?? tc("error")),
            },
        );
    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
            title={t("extendTrialTitle")}
            size="sm"
            footer={
                <DialogFooter
                    onCancel={() => onOpenChange(false)}
                    onConfirm={submit}
                    label={t("extendTrial")}
                    disabled={!valid}
                    pending={action.isPending}
                />
            }
        >
            <div className="flex flex-col gap-1.5">
                <Label htmlFor="trial-until">{t("trialUntil")}</Label>
                <DateInput
                    id="trial-until"
                    className="w-52"
                    clearable={false}
                    min={min}
                    max={max}
                    value={until}
                    onChange={setUntil}
                />
                <span className="text-muted-foreground text-xs">{t("trialRange")}</span>
                {error ? (
                    <p role="alert" className="text-danger text-sm">
                        {error}
                    </p>
                ) : null}
            </div>
        </Dialog>
    );
}

function ReactivateDialog({
    tenantId,
    sub,
    open,
    onOpenChange,
}: {
    tenantId: number;
    sub: Subscription;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const t = useTranslations("Subscriptions");
    const tc = useTranslations("Common");
    const action = useSubscriptionAction(tenantId);
    return (
        <ConfirmDialog
            open={open}
            onOpenChange={onOpenChange}
            title={t("reactivateTitle")}
            description={sub.status === "canceled" ? t("reactivateBody") : t("withdrawCancelBody")}
            confirmLabel={t("reactivate")}
            cancelLabel={tc("cancel")}
            onConfirm={() =>
                action.mutateAsync({ action: "reactivate" }).then(
                    () => toast.add({ title: t("reactivated"), data: { tone: "success" } }),
                    (err: unknown) => {
                        toast.add({ title: serverMessage(err) ?? tc("error"), data: { tone: "error" } });
                        throw err;
                    },
                )
            }
        />
    );
}

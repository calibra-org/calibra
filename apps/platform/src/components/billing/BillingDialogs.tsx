"use client";

import { OverlayTarget, SegmentedControl, SegmentedControlItem } from "@raayti/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useState } from "react";

import { Ltr } from "#/components/billing/invoice-ui";
import { ConsoleSelect } from "#/components/ConsoleSelect";
import { DateInput } from "#/components/DateInput";
import { Money } from "#/components/Money";
import { MoneyInput } from "#/components/MoneyInput";
import { ShopActionDialogs, type ShopActionRequest } from "#/components/shop/ShopActionDialogs";
import { Button, IconButton } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { Dialog } from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { NumberField } from "#/components/ui/number-field";
import { Skeleton } from "#/components/ui/skeleton";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { Plus, Trash2, TriangleAlert } from "#/icons";
import { fieldErrors, serverErrorWithCode, serverMessage } from "#/lib/errors";
import { billingTodayIso, formatMoneyExact } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import {
    type InvoiceLineInput,
    type PaymentInput,
    useBillingSettings,
    useInvoice,
    useInvoiceAction,
    useRecordPayment,
    useReversePayment,
    useSaveInvoice,
    useTenants,
} from "#/lib/queries";
import { useTenant } from "#/lib/queries/tenants";
import { routes } from "#/lib/routes";
import { SheetFrame, SheetLoading, SheetNotFound, useCloseSheet } from "#/lib/sheets";
import type { Invoice, PaymentRecorded } from "#/lib/types";

import { invoiceSheet, paymentSheet } from "./billing-sheets-definition";

/** Every billing dialog the console opens from a list row, a header, a palette entry or a shortcut. */
export type BillingDialogState =
    | { kind: "pay"; invoiceId: number }
    | { kind: "new"; tenantId?: number; tenantName?: string }
    | { kind: "edit"; invoice: Invoice }
    | { kind: "void" | "uncollectible"; invoiceId: number; tenantId: number; number: string | null }
    | { kind: "reverse"; paymentId: number; label: string }
    | null;

/**
 * One host for the billing sheets and dialogs, driven by `state`. Each one mounts through
 * `OverlayTarget`, so a closing dialog keeps showing the record it was opened for (no "Loading…" or
 * blank title flash during the exit animation) and each new opening, or a new record swapped in while
 * open, re-seeds its form. A payment that clears a non-payment suspension offers a prefilled restore.
 */
export function BillingDialogs({ state, onClose }: { state: BillingDialogState; onClose: () => void }) {
    const [restore, setRestore] = useState<ShopActionRequest | null>(null);
    const close = (open: boolean) => {
        if (!open) onClose();
    };
    /**
     * The two sheets are `?sheets=` layers (Back closes them, a reload or link reopens them): a request
     * for one is handed to the URL and the local state cleared; confirmations stay local dialogs.
     */
    const openPayment = paymentSheet.useOpen();
    const openInvoice = invoiceSheet.useOpen();
    useEffect(() => {
        if (state === null) return;
        if (state.kind === "pay") openPayment({ id: state.invoiceId });
        else if (state.kind === "new") openInvoice({ mode: "new", tenantId: state.tenantId ?? null });
        else if (state.kind === "edit") openInvoice({ mode: "edit", id: state.invoice.id });
        else return;
        onClose();
    }, [state, onClose, openPayment, openInvoice]);
    return (
        <>
            <paymentSheet.Host onRestore={(request) => setRestore(request)} />
            <invoiceSheet.Host />
            <OverlayTarget
                target={state?.kind === "void" || state?.kind === "uncollectible" ? state : null}
                identity={(reason) => `${reason.kind}:${reason.invoiceId}`}
            >
                {(reason, { open }) => <InvoiceReasonDialog state={reason} open={open} onOpenChange={close} />}
            </OverlayTarget>
            <OverlayTarget target={state?.kind === "reverse" ? state : null} identity={(reversal) => reversal.paymentId}>
                {(reversal, { open }) => <ReversePaymentDialog state={reversal} open={open} onOpenChange={close} />}
            </OverlayTarget>
            <ShopActionDialogs request={restore} onClose={() => setRestore(null)} />
        </>
    );
}

function FormError({ message }: { message: string | null }) {
    if (!message) return null;
    return (
        <p role="alert" className="text-danger text-sm">
            {message}
        </p>
    );
}

const METHODS = ["card_to_card", "bank_transfer", "cash", "other"] as const;

/** Content of the `?sheets=billing.payment~<invoiceId>` layer: record a payment against one invoice. */
export function RecordPaymentSheet({ onRestore }: { onRestore: (request: ShopActionRequest) => void }): ReactNode {
    const invoiceId = paymentSheet.useParams()?.id ?? null;
    const closeSheet = useCloseSheet();
    const onOpenChange = (_open: false) => closeSheet({ discard: true });
    const restoreAndClose = (request: ShopActionRequest) => {
        closeSheet({ discard: true });
        onRestore(request);
    };
    const t = useTranslations("Payments");
    const tc = useTranslations("Common");
    const locale = useLocale();
    const invoice = useInvoice(invoiceId);
    const record = useRecordPayment();
    const [amount, setAmount] = useState<number | null>(null);
    const [method, setMethod] = useState<(typeof METHODS)[number]>("card_to_card");
    const [reference, setReference] = useState("");
    const [paidOn, setPaidOn] = useState(billingTodayIso());
    const [payer, setPayer] = useState("");
    const [note, setNote] = useState("");
    const [allowDuplicate, setAllowDuplicate] = useState(false);
    const [duplicate, setDuplicate] = useState<{ paymentId: number; invoiceNumber: string | null } | null>(null);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [formError, setFormError] = useState<string | null>(null);
    const [done, setDone] = useState<PaymentRecorded | null>(null);

    const inv = invoice.data;
    const due = inv?.amount_due ?? 0;
    const value = amount ?? due;
    const needsRef = method === "card_to_card" || method === "bank_transfer";
    const valid =
        inv?.status === "open" &&
        value > 0 &&
        value <= due &&
        (!needsRef || reference.trim().length > 0) &&
        paidOn <= billingTodayIso();

    function submit() {
        if (!inv) return;
        setFormError(null);
        const input: PaymentInput = {
            amount: value,
            method,
            reference: reference.trim() || null,
            paid_on: paidOn,
            payer_name: payer.trim() || null,
            receipt_note: note.trim() || null,
            allow_duplicate_reference: allowDuplicate || undefined,
        };
        record.mutate(
            { invoiceId: inv.id, input },
            {
                onSuccess: (res) => {
                    toast.add({ title: t("recorded", { number: res.invoice.number ?? "" }), data: { tone: "success" } });
                    if (res.suggest_restore) {
                        toast.add({ title: t("suggestRestore"), data: { tone: "info" } });
                        setDone(res);
                    } else onOpenChange(false);
                },
                onError: (err) => {
                    const dup = serverErrorWithCode(err, "E_DUPLICATE_REFERENCE");
                    if (dup) {
                        setDuplicate({
                            paymentId: Number(dup.payment_id),
                            invoiceNumber: (dup.invoice_number as string) ?? null,
                        });
                        return;
                    }
                    const fields = fieldErrors(err);
                    setErrors(fields);
                    if (Object.keys(fields).length === 0) setFormError(serverMessage(err) ?? tc("error"));
                },
            },
        );
    }

    const footer = done ? (
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
            <span className="me-auto text-sm">{t("restorePrompt")}</span>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
                {tc("dismiss")}
            </Button>
            <Button
                variant="primary"
                onClick={() =>
                    restoreAndClose({
                        action: "restore",
                        shop: done.invoice.tenant,
                        defaultReason: t("restoreReason", { number: done.invoice.number ?? "" }),
                    })
                }
            >
                {t("restore")}
            </Button>
        </div>
    ) : (
        <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={record.isPending} onClick={() => onOpenChange(false)}>
                {tc("cancel")}
            </Button>
            {/* oxlint-disable-next-line raayti/single-primary-action -- the restore footer and the record footer are the two branches of one ternary */}
            <Button
                variant="primary"
                disabled={!valid || (duplicate !== null && !allowDuplicate)}
                isLoading={record.isPending}
                onClick={submit}
            >
                {t("record")}
            </Button>
        </div>
    );

    return (
        <SheetFrame title={t("recordTitle")} footer={footer}>
            {invoice.isError && !inv ? (
                <div role="alert" className="flex flex-col items-start gap-3 text-sm">
                    <p className="flex items-center gap-1.5 text-danger">
                        <TriangleAlert className="size-4" aria-hidden="true" />
                        {tc("error")}
                    </p>
                    <Button size="sm" variant="outline" onClick={() => invoice.refetch()}>
                        {tc("retry")}
                    </Button>
                </div>
            ) : !inv ? (
                <div className="flex flex-col gap-4" aria-busy="true">
                    <Skeleton className="h-9 w-full" />
                    {["amount", "method", "reference"].map((k) => (
                        <div key={k} className="flex flex-col gap-1.5">
                            <Skeleton className="h-4 w-20" />
                            <Skeleton className="h-9 w-full" />
                        </div>
                    ))}
                </div>
            ) : (
                <div className="flex flex-col gap-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-inset px-3 py-2 text-sm">
                        <span>
                            <Ltr>{inv.number ?? "—"}</Ltr> · {inv.tenant.name}
                        </span>
                        <span className="tabular-nums">
                            {t("amountDue")}: <strong>{formatMoneyExact(due, locale)}</strong>
                        </span>
                    </div>
                    {inv.status !== "open" ? <p className="text-warning text-sm">{t("notOpen")}</p> : null}
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="pay-amount">{t("amount")}</Label>
                        <MoneyInput
                            id="pay-amount"
                            value={value}
                            onValueChange={setAmount}
                            invalid={Boolean(errors.amount) || value > due}
                        />
                        <span className="text-muted-foreground text-xs">{value >= due ? t("full") : t("partial")}</span>
                        {errors.amount ? <span className="text-danger text-xs">{errors.amount}</span> : null}
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <Label>{t("method")}</Label>
                        <SegmentedControl aria-label={t("method")} size="md" value={method} onValueChange={setMethod}>
                            {METHODS.map((m) => (
                                <SegmentedControlItem key={m} value={m}>
                                    {t(`method_${m}`)}
                                </SegmentedControlItem>
                            ))}
                        </SegmentedControl>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <div className="flex flex-col gap-1.5">
                            <Label htmlFor="pay-ref">
                                {t("reference")}
                                {needsRef ? " *" : ""}
                            </Label>
                            <Input
                                id="pay-ref"
                                dir="ltr"
                                className="font-mono"
                                value={reference}
                                aria-invalid={Boolean(errors.reference)}
                                onChange={(e) => {
                                    setReference(e.target.value);
                                    setDuplicate(null);
                                    setAllowDuplicate(false);
                                }}
                            />
                            {errors.reference ? <span className="text-danger text-xs">{errors.reference}</span> : null}
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <Label htmlFor="pay-date">{t("paidOn")}</Label>
                            <DateInput
                                id="pay-date"
                                className="w-full"
                                clearable={false}
                                max={billingTodayIso()}
                                value={paidOn}
                                onChange={setPaidOn}
                            />
                            {errors.paid_on ? <span className="text-danger text-xs">{errors.paid_on}</span> : null}
                        </div>
                    </div>
                    {duplicate ? (
                        <div className="flex flex-col gap-2 rounded-md border border-warning-border bg-warning-subtle p-3 text-sm">
                            <p className="flex items-center gap-1.5">
                                <TriangleAlert className="size-4 text-warning" aria-hidden="true" />
                                {t("duplicate")} {duplicate.invoiceNumber ? <Ltr>{duplicate.invoiceNumber}</Ltr> : null}
                            </p>
                            <label className="flex items-center gap-2">
                                <Checkbox checked={allowDuplicate} onCheckedChange={(v) => setAllowDuplicate(v === true)} />
                                {t("recordAnyway")}
                            </label>
                        </div>
                    ) : null}
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="pay-payer">{t("payer")}</Label>
                        <Input id="pay-payer" value={payer} onChange={(e) => setPayer(e.target.value)} />
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="pay-note">{t("note")}</Label>
                        <Textarea
                            id="pay-note"
                            rows={2}
                            maxLength={1000}
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                        />
                    </div>
                    <FormError message={formError} />
                </div>
            )}
        </SheetFrame>
    );
}

const LINE_KINDS = ["custom", "plan", "setup", "adjustment", "discount"] as const;
type DraftLine = InvoiceLineInput & { key: number };

let lineKey = 0;
const blankLine = (): DraftLine => ({ key: ++lineKey, kind: "custom", description: "", quantity: 1, unit_amount: 0 });

/** Same math as the server (`computeTotals`), for the live preview only — the server recomputes. */
export function previewTotals(lines: InvoiceLineInput[], taxRateBp: number) {
    const totals = lines.map((l) => (l.kind === "discount" ? -1 : 1) * l.quantity * l.unit_amount);
    const subtotal = totals.filter((v) => v > 0).reduce((s, v) => s + v, 0);
    const discount = Math.min(-totals.filter((v) => v < 0).reduce((s, v) => s + v, 0), subtotal);
    const tax = Math.round(((subtotal - discount) * taxRateBp) / 10_000);
    return { subtotal, discount, tax, total: subtotal - discount + tax };
}

function ShopPicker({
    value,
    onChange,
}: {
    value: { id: number; name: string } | null;
    onChange: (shop: { id: number; name: string } | null) => void;
}) {
    const t = useTranslations("Invoices");
    const [q, setQ] = useState("");
    const results = useTenants({ page: 1, q: q.trim() || undefined, tab: "all", limit: 8 });
    if (value) {
        return (
            <div className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm">
                <span className="font-medium">{value.name}</span>
                <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
                    {t("changeShop")}
                </Button>
            </div>
        );
    }
    return (
        <div className="flex flex-col gap-1">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("searchShop")} aria-label={t("searchShop")} />
            <ul className="max-h-48 overflow-y-auto rounded-md border border-border">
                {(results.data?.data ?? []).map((shop) => (
                    <li key={shop.id}>
                        <button
                            type="button"
                            className="flex w-full items-center justify-between px-3 py-1.5 text-start text-sm hover:bg-accent"
                            onClick={() => onChange({ id: shop.id, name: shop.name })}
                        >
                            <span>{shop.name}</span>
                            <Ltr className="text-muted-foreground text-xs">{shop.slug}</Ltr>
                        </button>
                    </li>
                ))}
            </ul>
        </div>
    );
}

/**
 * New-invoice sheet; with `editing` it reopens a saved draft pre-filled (lines, due date, notes) and
 * saves through the draft PATCH. A draft's shop and kind are fixed once saved, so they show read-only.
 */
export function NewInvoiceSheet(): ReactNode {
    const target = invoiceSheet.useParams();
    const invoice = useInvoice(target?.mode === "edit" ? target.id : null);
    const tenant = useTenant(target?.mode === "new" ? target.tenantId : null);
    if (target === null) return <SheetNotFound />;
    if (target.mode === "edit") {
        if (invoice.isError) return <SheetNotFound />;
        if (invoice.data === undefined) return <SheetLoading />;
        return <InvoiceEditor key={`edit:${target.id}`} presetTenant={null} editing={invoice.data} />;
    }
    if (target.tenantId !== null && tenant.data === undefined) return tenant.isError ? <SheetNotFound /> : <SheetLoading />;
    const preset = tenant.data === undefined ? null : { id: tenant.data.id, name: tenant.data.name };
    return <InvoiceEditor key={`new:${target.tenantId ?? ""}`} presetTenant={preset} editing={null} />;
}

function InvoiceEditor({
    presetTenant,
    editing,
}: {
    presetTenant: { id: number; name: string } | null;
    editing: Invoice | null;
}) {
    const closeSheet = useCloseSheet();
    const onOpenChange = (_open: false) => closeSheet({ discard: true });
    const t = useTranslations("Invoices");
    const tc = useTranslations("Common");
    const locale = useLocale();
    const settings = useBillingSettings();
    const save = useSaveInvoice();
    const [shop, setShop] = useState(editing ? { id: editing.tenant.id, name: editing.tenant.name } : presetTenant);
    const [kind, setKind] = useState<"manual" | "setup">(editing?.kind === "setup" ? "setup" : "manual");
    const [lines, setLines] = useState<DraftLine[]>(() =>
        editing && editing.lines.length > 0
            ? editing.lines.map((l) => ({
                  key: ++lineKey,
                  kind: l.kind,
                  description: l.description,
                  quantity: l.quantity,
                  unit_amount: l.unit_amount,
              }))
            : [blankLine()],
    );
    const [dueAt, setDueAt] = useState(editing?.due_at ?? "");
    const [notes, setNotes] = useState(editing?.notes ?? "");
    const [internal, setInternal] = useState(editing?.internal_note ?? "");
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [formError, setFormError] = useState<string | null>(null);
    const [created, setCreated] = useState<{ id: number; number: string | null } | null>(null);

    const taxBp = settings.data?.tax_rate_bp ?? 0;
    const totals = previewTotals(lines, taxBp);
    const valid = shop !== null && totals.total > 0 && lines.every((l) => l.description.trim().length > 0);

    function update(key: number, patch: Partial<DraftLine>) {
        setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    }

    function onSaveError(err: unknown) {
        const fields = fieldErrors(err);
        setErrors(fields);
        if (Object.keys(fields).length === 0) setFormError(serverMessage(err) ?? tc("error"));
    }

    function saveEdit() {
        if (!editing) return;
        setFormError(null);
        save.mutate(
            {
                id: editing.id,
                patch: {
                    lines: lines.map(({ key: _key, ...line }) => ({ ...line, description: line.description.trim() })),
                    due_at: dueAt || null,
                    notes: notes.trim() || null,
                    internal_note: internal.trim() || null,
                },
            },
            {
                onSuccess: () => {
                    toast.add({ title: t("draftUpdated"), data: { tone: "success" } });
                    onOpenChange(false);
                },
                onError: onSaveError,
            },
        );
    }

    function submit(issue: boolean) {
        if (!shop) return;
        setFormError(null);
        save.mutate(
            {
                input: {
                    tenant_id: shop.id,
                    kind,
                    lines: lines.map(({ key: _key, ...line }) => ({ ...line, description: line.description.trim() })),
                    due_at: dueAt || null,
                    notes: notes.trim() || null,
                    internal_note: internal.trim() || null,
                    issue,
                },
            },
            {
                onSuccess: (invoice) => {
                    toast.add({
                        title: issue ? t("issued", { number: invoice.number ?? "" }) : t("draftSaved"),
                        data: { tone: "success" },
                    });
                    setCreated({ id: invoice.id, number: invoice.number });
                },
                onError: onSaveError,
            },
        );
    }

    return (
        <SheetFrame
            title={editing ? t("editTitle") : t("newTitle")}
            footer={
                editing ? (
                    <div className="flex justify-end gap-2">
                        <Button variant="outline" onClick={() => onOpenChange(false)}>
                            {tc("cancel")}
                        </Button>
                        <Button variant="primary" disabled={!valid} isLoading={save.isPending} onClick={saveEdit}>
                            {tc("save")}
                        </Button>
                    </div>
                ) : created ? (
                    <div className="flex justify-end gap-2">
                        <Button variant="outline" onClick={() => onOpenChange(false)}>
                            {tc("dismiss")}
                        </Button>
                        <Button
                            variant="primary"
                            render={
                                <Link
                                    href={routes.billing.invoice.generate({ id: created.id })}
                                    onClick={() => onOpenChange(false)}
                                />
                            }
                        >
                            {t("view")}
                        </Button>
                    </div>
                ) : (
                    <div className="flex justify-end gap-2">
                        <Button variant="outline" disabled={!valid} isLoading={save.isPending} onClick={() => submit(false)}>
                            {t("saveDraft")}
                        </Button>
                        <Button variant="primary" disabled={!valid} isLoading={save.isPending} onClick={() => submit(true)}>
                            {t("issue")}
                        </Button>
                    </div>
                )
            }
        >
            {created ? (
                <p className="text-sm">{created.number ? t("issued", { number: created.number }) : t("draftSaved")}</p>
            ) : (
                <div className="flex flex-col gap-4">
                    <div className="flex flex-col gap-1.5">
                        <Label>{t("shop")}</Label>
                        {editing ? (
                            <p className="font-medium text-sm">{editing.tenant.name}</p>
                        ) : (
                            <ShopPicker value={shop} onChange={setShop} />
                        )}
                        {errors.tenant_id ? <span className="text-danger text-xs">{errors.tenant_id}</span> : null}
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <Label>{t("kind")}</Label>
                        {editing ? (
                            <p className="text-sm">{t(`kind_${editing.kind}`)}</p>
                        ) : (
                            <SegmentedControl aria-label={t("kind")} size="md" value={kind} onValueChange={setKind}>
                                <SegmentedControlItem value="manual">{t("kind_manual")}</SegmentedControlItem>
                                <SegmentedControlItem value="setup">{t("kind_setup")}</SegmentedControlItem>
                            </SegmentedControl>
                        )}
                    </div>
                    <div className="flex flex-col gap-2">
                        <Label>{t("lines")}</Label>
                        {lines.map((line) => (
                            <div
                                key={line.key}
                                className="grid grid-cols-12 items-start gap-2 rounded-md border border-border p-2"
                            >
                                <div className="col-span-12 sm:col-span-4">
                                    <ConsoleSelect
                                        ariaLabel={t("lineKind")}
                                        value={line.kind}
                                        onValueChange={(v) => update(line.key, { kind: v as DraftLine["kind"] })}
                                        options={LINE_KINDS.map((k) => ({ value: k, label: t(`line_${k}`) }))}
                                    />
                                </div>
                                <div className="col-span-12 sm:col-span-8">
                                    <Input
                                        value={line.description}
                                        maxLength={300}
                                        placeholder={t("lineDescription")}
                                        aria-label={t("lineDescription")}
                                        onChange={(e) => update(line.key, { description: e.target.value })}
                                    />
                                </div>
                                <div className="col-span-4 sm:col-span-3">
                                    <NumberField
                                        value={line.quantity}
                                        min={1}
                                        onValueChange={(v) => update(line.key, { quantity: Math.max(1, Math.round(v ?? 1)) })}
                                    />
                                </div>
                                <div className="col-span-8 sm:col-span-5">
                                    <MoneyInput
                                        value={line.unit_amount}
                                        onValueChange={(v) => update(line.key, { unit_amount: v })}
                                    />
                                </div>
                                <div className="col-span-10 flex h-9 items-center justify-end text-sm tabular-nums sm:col-span-3">
                                    {formatMoneyExact(
                                        (line.kind === "discount" ? -1 : 1) * line.quantity * line.unit_amount,
                                        locale,
                                    )}
                                </div>
                                <div className="col-span-2 flex justify-end sm:col-span-1">
                                    <IconButton
                                        variant="ghost"
                                        tone="danger"
                                        aria-label={t("removeLine")}
                                        disabled={lines.length <= 1}
                                        onClick={() => setLines((ls) => ls.filter((l) => l.key !== line.key))}
                                    >
                                        <Trash2 className="size-4" aria-hidden="true" />
                                    </IconButton>
                                </div>
                            </div>
                        ))}
                        <Button
                            variant="outline"
                            size="sm"
                            className="self-start"
                            disabled={lines.length >= 50}
                            onClick={() => setLines((ls) => [...ls, blankLine()])}
                        >
                            <Plus className="size-3.5" aria-hidden="true" />
                            {t("addLine")}
                        </Button>
                        {errors.lines ? <span className="text-danger text-xs">{errors.lines}</span> : null}
                    </div>
                    <dl className="ms-auto grid w-full max-w-xs grid-cols-2 gap-1 text-sm tabular-nums">
                        <dt className="text-muted-foreground">{t("subtotal")}</dt>
                        <dd className="text-end">{formatMoneyExact(totals.subtotal, locale)}</dd>
                        {totals.discount > 0 ? (
                            <>
                                <dt className="text-muted-foreground">{t("discount")}</dt>
                                <dd className="text-end">
                                    <Money value={totals.discount} negative />
                                </dd>
                            </>
                        ) : null}
                        {taxBp > 0 ? (
                            <>
                                <dt className="text-muted-foreground">{t("tax")}</dt>
                                <dd className="text-end">{formatMoneyExact(totals.tax, locale)}</dd>
                            </>
                        ) : null}
                        <dt className="font-medium">{t("total")}</dt>
                        <dd className="text-end font-medium">{formatMoneyExact(totals.total, locale)}</dd>
                    </dl>
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="inv-due">{t("dueAt")}</Label>
                        <div className="flex items-center gap-2">
                            <DateInput id="inv-due" className="w-44" value={dueAt} onChange={setDueAt} />
                            {dueAt ? null : <span className="text-muted-foreground text-xs">{t("dueDefault")}</span>}
                        </div>
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="inv-notes">{t("notes")}</Label>
                        <Textarea id="inv-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="inv-internal">{t("internalNote")}</Label>
                        <Textarea id="inv-internal" rows={2} value={internal} onChange={(e) => setInternal(e.target.value)} />
                    </div>
                    <FormError message={formError} />
                </div>
            )}
        </SheetFrame>
    );
}

function InvoiceReasonDialog({
    state,
    open,
    onOpenChange,
}: {
    state: { kind: "void" | "uncollectible"; invoiceId: number; tenantId: number; number: string | null } | null;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const t = useTranslations("Invoices");
    const tc = useTranslations("Common");
    const action = useInvoiceAction({ inline: true });
    const [reason, setReason] = useState("");
    const [error, setError] = useState<string | null>(null);
    const kind = state?.kind ?? "void";
    function submit() {
        if (!state) return;
        action.mutate(
            {
                id: state.invoiceId,
                tenantId: state.tenantId,
                request: { action: kind === "void" ? "void" : "mark-uncollectible", reason: reason.trim() },
            },
            {
                onSuccess: () => {
                    toast.add({ title: t(kind === "void" ? "voided" : "writtenOff"), data: { tone: "success" } });
                    onOpenChange(false);
                },
                onError: (err) => setError(serverMessage(err) ?? tc("error")),
            },
        );
    }
    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
            title={t(kind === "void" ? "voidTitle" : "uncollectibleTitle", { number: state?.number ?? "" })}
            description={t(kind === "void" ? "voidBody" : "uncollectibleBody")}
            footer={
                <div className="flex justify-end gap-2">
                    <Button variant="outline" disabled={action.isPending} onClick={() => onOpenChange(false)}>
                        {tc("cancel")}
                    </Button>
                    <Button
                        variant="primary"
                        tone="danger"
                        disabled={reason.trim().length < 3}
                        isLoading={action.isPending}
                        onClick={submit}
                    >
                        {t(kind === "void" ? "void" : "markUncollectible")}
                    </Button>
                </div>
            }
        >
            <div className="flex flex-col gap-1.5">
                <Label htmlFor="invoice-reason">{t("reason")}</Label>
                <Textarea
                    id="invoice-reason"
                    rows={3}
                    maxLength={500}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                />
                <FormError message={error} />
            </div>
        </Dialog>
    );
}

function ReversePaymentDialog({
    state,
    open,
    onOpenChange,
}: {
    state: { kind: "reverse"; paymentId: number; label: string } | null;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const t = useTranslations("Payments");
    const tc = useTranslations("Common");
    const reverse = useReversePayment();
    const [reason, setReason] = useState("");
    const [error, setError] = useState<string | null>(null);
    function submit() {
        if (!state) return;
        reverse.mutate(
            { id: state.paymentId, reason: reason.trim() },
            {
                onSuccess: () => {
                    toast.add({ title: t("reversed"), data: { tone: "success" } });
                    onOpenChange(false);
                },
                onError: (err) => setError(serverMessage(err) ?? tc("error")),
            },
        );
    }
    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
            title={t("reverseTitle")}
            description={state ? t("reverseBody", { label: state.label }) : undefined}
            footer={
                <div className="flex justify-end gap-2">
                    <Button variant="outline" disabled={reverse.isPending} onClick={() => onOpenChange(false)}>
                        {tc("cancel")}
                    </Button>
                    <Button
                        variant="primary"
                        tone="danger"
                        disabled={reason.trim().length < 3}
                        isLoading={reverse.isPending}
                        onClick={submit}
                    >
                        {t("reverse")}
                    </Button>
                </div>
            }
        >
            <div className="flex flex-col gap-1.5">
                <Label htmlFor="reverse-reason">{t("reason")}</Label>
                <Textarea
                    id="reverse-reason"
                    rows={3}
                    maxLength={500}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                />
                <FormError message={error} />
            </div>
        </Dialog>
    );
}

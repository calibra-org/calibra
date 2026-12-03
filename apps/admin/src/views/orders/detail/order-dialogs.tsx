"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";

import { Field } from "#/components/record/field";
import { SettingRow } from "#/components/record/setting-row";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import {
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogRoot,
    DialogTitle,
} from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import { ProviderLogo } from "#/components/ui/provider-logo";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { formatMoney, formatNumber, formatOrderNumber } from "#/lib/format";
import { runWithToast } from "#/lib/mutation-toast";
import { useMarkPaid, useMarkShipped, useUpdateOrderHeader, useUpdateOrderStatus } from "#/lib/queries/orders";
import { type AdminShippingCarrier, useShippingCarriers, useShippingMethods } from "#/lib/queries/shipping";
import type { AdminOrder, OrderStatus } from "#/lib/types";

import { isShipped } from "../shared/order-actions";

/** Carrier select values that are not a registry code. */
const NO_CARRIER = "__none";
const OTHER_CARRIER = "__other";

/**
 * The carrier the order's shipping method names (`tipax` for a Tipax method), else the one a
 * recorded shipment already carries, else none (the shop's own courier).
 */
export function defaultCarrier(
    order: Pick<AdminOrder, "shippingInfo" | "shippingLines">,
    methods: { code: string; carrier_code: string | null }[],
): string | null {
    const recorded = order.shippingInfo?.carrier ?? null;
    if (recorded !== null && recorded.trim() !== "") return recorded;
    const code = order.shippingLines[0]?.methodCode ?? null;
    const method = methods.find((row) => row.code === code);
    if (method?.carrier_code !== null && method?.carrier_code !== undefined && method.carrier_code !== "other") {
        return method.carrier_code;
    }
    return null;
}

/** A carrier code's display name from the registry, else the stored text as written. */
export function carrierLabel(code: string | null, carriers: AdminShippingCarrier[], locale: Locale): string | null {
    if (code === null || code.trim() === "") return null;
    const known = carriers.find((carrier) => carrier.code === code);
    return known === undefined ? code : known.name[locale] || known.name.fa;
}

interface ShipOrderDialogProps {
    order: AdminOrder;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** `ship` records the shipment; `tracking` corrects a recorded one (no notification). */
    mode: "ship" | "tracking";
}

/**
 * «ثبت ارسال» (`docs/detail-pages.md` §3.3 (4)): the carrier (with its logo, defaulting to the order's
 * method), the tracking code and URL, whether to tell the customer, and a packing checklist. Cash on
 * delivery ships before it is paid: the order keeps its status until the cash is confirmed.
 */
export function ShipOrderDialog({ order, open, onOpenChange, mode }: ShipOrderDialogProps) {
    const t = useTranslations("Orders.record.shipDialog");
    const locale = useLocale() as Locale;
    const { data: carriers = [] } = useShippingCarriers();
    const { data: methods = [] } = useShippingMethods();
    const markShipped = useMarkShipped();
    const ids = { carrier: useId(), other: useId(), tracking: useId(), url: useId(), notify: useId() };

    const initialCarrier = useMemo(() => defaultCarrier(order, methods), [order, methods]);
    const [carrierChoice, setCarrierChoice] = useState<string | null>(null);
    const [otherName, setOtherName] = useState("");
    const [tracking, setTracking] = useState(order.shippingInfo?.trackingNumber ?? "");
    const [trackingUrl, setTrackingUrl] = useState(order.shippingInfo?.trackingUrl ?? "");
    const [notify, setNotify] = useState(true);
    const [packed, setPacked] = useState<Record<number, boolean>>({});

    const known = (code: string | null) => code !== null && carriers.some((carrier) => carrier.code === code);
    const fallbackChoice = initialCarrier === null ? NO_CARRIER : known(initialCarrier) ? initialCarrier : OTHER_CARRIER;
    const choice = carrierChoice ?? fallbackChoice;
    const otherValue = carrierChoice === null && fallbackChoice === OTHER_CARRIER ? (initialCarrier ?? "") : otherName;
    const carrier = choice === NO_CARRIER ? null : choice === OTHER_CARRIER ? otherValue.trim() || null : choice;
    const cod = order.paymentMethodCode === "cod" && order.status !== "processing";

    const submit = () =>
        runWithToast(
            () =>
                markShipped.mutateAsync({
                    id: order.id,
                    carrier,
                    tracking_number: tracking.trim() || null,
                    tracking_url: trackingUrl.trim() || null,
                    notify_customer: mode === "ship" ? notify : false,
                }),
            { success: mode === "ship" ? t("done") : t("trackingSaved"), error: t("failed") },
            { rethrow: true },
        ).then(
            () => onOpenChange(false),
            () => undefined,
        );

    const carrierName = (code: string) => carriers.find((row) => row.code === code)?.name[locale] ?? code;

    return (
        <DialogRoot open={open} onOpenChange={onOpenChange}>
            <DialogContent size="md">
                <DialogHeader>
                    <DialogTitle>
                        {mode === "ship" ? t("title", { number: formatOrderNumber(order.orderNumber, locale) }) : t("editTitle")}
                    </DialogTitle>
                    {mode === "ship" && cod && <DialogDescription>{t("codHint")}</DialogDescription>}
                </DialogHeader>
                <DialogBody>
                    <form
                        id={`${ids.carrier}-form`}
                        className="flex flex-col gap-4"
                        onSubmit={(event) => {
                            event.preventDefault();
                            void submit();
                        }}
                    >
                        <Field label={t("carrier")} htmlFor={ids.carrier}>
                            <Select
                                value={choice}
                                onValueChange={(value) => setCarrierChoice(typeof value === "string" ? value : NO_CARRIER)}
                            >
                                <SelectTrigger id={ids.carrier}>
                                    <SelectValue>
                                        {(value) => {
                                            if (value === NO_CARRIER || typeof value !== "string") return t("noCarrier");
                                            if (value === OTHER_CARRIER) return t("carrierOther");
                                            return (
                                                <span className="inline-flex items-center gap-2">
                                                    <ProviderLogo code={value} size="xs" name={carrierName(value)} />
                                                    {carrierName(value)}
                                                </span>
                                            );
                                        }}
                                    </SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value={NO_CARRIER}>{t("noCarrier")}</SelectItem>
                                    {carriers.map((row) => (
                                        <SelectItem key={row.code} value={row.code}>
                                            <span className="inline-flex items-center gap-2">
                                                <ProviderLogo code={row.code} size="xs" name={row.name[locale]} />
                                                {row.name[locale] || row.name.fa}
                                            </span>
                                        </SelectItem>
                                    ))}
                                    <SelectItem value={OTHER_CARRIER}>{t("carrierOther")}</SelectItem>
                                </SelectContent>
                            </Select>
                        </Field>
                        {choice === OTHER_CARRIER && (
                            <Field label={t("carrierName")} htmlFor={ids.other}>
                                <Input
                                    id={ids.other}
                                    value={otherValue}
                                    onChange={(event) => {
                                        setCarrierChoice(OTHER_CARRIER);
                                        setOtherName(event.target.value);
                                    }}
                                />
                            </Field>
                        )}
                        <Field label={t("tracking")} htmlFor={ids.tracking}>
                            <Input
                                id={ids.tracking}
                                dir="ltr"
                                autoComplete="off"
                                value={tracking}
                                onChange={(event) => setTracking(event.target.value)}
                            />
                        </Field>
                        <Field label={t("trackingUrl")} htmlFor={ids.url} hint={t("optional")}>
                            <Input
                                id={ids.url}
                                dir="ltr"
                                type="url"
                                inputMode="url"
                                placeholder="https://"
                                value={trackingUrl}
                                onChange={(event) => setTrackingUrl(event.target.value)}
                            />
                        </Field>
                        {mode === "ship" && (
                            <SettingRow
                                htmlFor={ids.notify}
                                label={t("notify")}
                                control={<Switch id={ids.notify} checked={notify} onCheckedChange={(next) => setNotify(next)} />}
                            />
                        )}
                        {mode === "ship" && order.lineItems.length > 0 && (
                            <fieldset className="flex min-w-0 flex-col gap-2">
                                <legend className="mb-1.5 font-medium text-foreground text-ui">{t("checklist")}</legend>
                                <ul className="flex flex-col divide-y divide-border-subtle rounded-md bg-inset px-3">
                                    {order.lineItems.map((line) => {
                                        const id = `${ids.carrier}-line-${line.id}`;
                                        return (
                                            <li key={line.id} className="flex items-center gap-3 py-2">
                                                <Checkbox
                                                    id={id}
                                                    checked={packed[line.id] === true}
                                                    onCheckedChange={(next) =>
                                                        setPacked((current) => ({ ...current, [line.id]: next === true }))
                                                    }
                                                />
                                                <label htmlFor={id} className="flex min-w-0 flex-1 flex-col text-ui">
                                                    <span className="truncate">{line.name[locale] || line.name.fa}</span>
                                                    {line.variantLabel !== null && (
                                                        <span className="text-meta text-muted-foreground">
                                                            {line.variantLabel}
                                                        </span>
                                                    )}
                                                </label>
                                                <span className="shrink-0 font-medium text-ui tabular-nums">
                                                    × {formatNumber(line.quantity, locale)}
                                                </span>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </fieldset>
                        )}
                    </form>
                </DialogBody>
                <DialogFooter>
                    <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                        {t("cancel")}
                    </Button>
                    <Button
                        type="submit"
                        form={`${ids.carrier}-form`}
                        variant="primary"
                        isLoading={markShipped.isPending}
                        data-testid="ship-submit"
                    >
                        {mode === "ship" ? t("submit") : t("save")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </DialogRoot>
    );
}

interface MarkPaidDialogProps {
    order: AdminOrder;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

/**
 * «تأیید دریافت وجه» (cash on delivery) and «تأیید واریز» (bank transfer, with the bank's reference).
 * Names the amount and what happens next: processing, or completed when the parcel already went out.
 */
export function MarkPaidDialog({ order, open, onOpenChange }: MarkPaidDialogProps) {
    const t = useTranslations("Orders.record.markPaid");
    const locale = useLocale() as Locale;
    const markPaid = useMarkPaid();
    const referenceId = useId();
    const [reference, setReference] = useState("");
    const transfer = order.paymentMethodCode === "bank_transfer";
    const amount = formatMoney(order.grandTotal, locale);
    const number = formatOrderNumber(order.orderNumber, locale);
    const body = transfer
        ? t("transferBody", { amount })
        : isShipped(order)
          ? t("codShippedBody", { amount })
          : t("codBody", { amount });

    const submit = () =>
        runWithToast(
            () => markPaid.mutateAsync({ id: order.id, reference: transfer ? reference : null }),
            { success: t("done"), error: t("failed") },
            { rethrow: true },
        ).then(
            () => onOpenChange(false),
            () => undefined,
        );

    return (
        <DialogRoot open={open} onOpenChange={onOpenChange}>
            <DialogContent size="md">
                <DialogHeader>
                    <DialogTitle>{transfer ? t("transferTitle", { number }) : t("codTitle", { number })}</DialogTitle>
                    <DialogDescription>{body}</DialogDescription>
                </DialogHeader>
                {transfer && (
                    <DialogBody>
                        <Field label={t("reference")} htmlFor={referenceId} hint={t("referenceHint")}>
                            <Input
                                id={referenceId}
                                dir="ltr"
                                autoComplete="off"
                                value={reference}
                                onChange={(event) => setReference(event.target.value)}
                                onKeyDown={(event) => {
                                    if (event.key === "Enter") {
                                        event.preventDefault();
                                        void submit();
                                    }
                                }}
                            />
                        </Field>
                    </DialogBody>
                )}
                <DialogFooter>
                    <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                        {t("cancel")}
                    </Button>
                    <Button
                        type="button"
                        variant="primary"
                        isLoading={markPaid.isPending}
                        onClick={() => void submit()}
                        data-testid="mark-paid-confirm"
                    >
                        {transfer ? t("confirmTransfer") : t("confirmCod")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </DialogRoot>
    );
}

interface CancelOrderDialogProps {
    order: AdminOrder;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

/** The pure cancel of an unpaid order: a reason (kept in the activity) and «موجودی آزاد می‌شود». */
export function CancelOrderDialog({ order, open, onOpenChange }: CancelOrderDialogProps) {
    const t = useTranslations("Orders.record.cancelDialog");
    const locale = useLocale() as Locale;
    const update = useUpdateOrderStatus();
    const reasonId = useId();
    const [reason, setReason] = useState("");

    const submit = () =>
        runWithToast(
            () =>
                update.mutateAsync({
                    id: order.id,
                    to_status: "cancelled",
                    ...(reason.trim() === "" ? {} : { reason: reason.trim() }),
                }),
            { success: t("done"), error: t("failed") },
            { rethrow: true },
        ).then(
            () => onOpenChange(false),
            () => undefined,
        );

    return (
        <DialogRoot open={open} onOpenChange={onOpenChange}>
            <DialogContent size="md">
                <DialogHeader>
                    <DialogTitle>{t("title", { number: formatOrderNumber(order.orderNumber, locale) })}</DialogTitle>
                    <DialogDescription>{t("body")}</DialogDescription>
                </DialogHeader>
                <DialogBody>
                    <Field label={t("reason")} htmlFor={reasonId} hint={t("reasonHint")}>
                        <Textarea id={reasonId} rows={2} value={reason} onChange={(event) => setReason(event.target.value)} />
                    </Field>
                </DialogBody>
                <DialogFooter>
                    <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                        {t("keep")}
                    </Button>
                    <Button
                        type="button"
                        variant="primary"
                        tone="danger"
                        isLoading={update.isPending}
                        onClick={() => void submit()}
                        data-testid="cancel-confirm"
                    >
                        {t("confirm")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </DialogRoot>
    );
}

/** The plain status moves: each one a named action with its own confirm. */
export type StatusMove = "submitDraft" | "cancelDraft" | "hold" | "markFailed" | "complete" | "reopen";

const MOVE_TARGET: Record<StatusMove, OrderStatus> = {
    submitDraft: "pending",
    cancelDraft: "cancelled",
    hold: "on_hold",
    markFailed: "failed",
    complete: "completed",
    reopen: "pending",
};

const MOVE_TONE: Record<StatusMove, "default" | "danger" | "neutral"> = {
    submitDraft: "default",
    cancelDraft: "danger",
    hold: "neutral",
    markFailed: "danger",
    complete: "default",
    reopen: "default",
};

/** Confirms one {@link StatusMove} and posts it to the status endpoint. */
export function StatusMoveDialog({
    order,
    move,
    open,
    onOpenChange,
}: {
    order: AdminOrder;
    move: StatusMove;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const t = useTranslations("Orders.record.moves");
    const locale = useLocale() as Locale;
    const update = useUpdateOrderStatus();
    const number = formatOrderNumber(order.orderNumber, locale);
    return (
        <ConfirmDialog
            open={open}
            onOpenChange={onOpenChange}
            title={t(`${move}.title`, { number })}
            description={t(`${move}.body`)}
            confirmLabel={t(`${move}.confirm`)}
            cancelLabel={t("cancel")}
            tone={MOVE_TONE[move]}
            onConfirm={() =>
                runWithToast(
                    () => update.mutateAsync({ id: order.id, to_status: MOVE_TARGET[move] }),
                    { success: t(`${move}.done`), error: t("failed") },
                    { rethrow: true },
                )
            }
        />
    );
}

const UNLOCK_WORD = "UNLOCK";

/**
 * «باز کردن قفل» for an order past its auto-lock window: the owner types the word to confirm, so a
 * finished order is never reopened by a stray click.
 */
export function UnlockOrderDialog({
    order,
    open,
    onOpenChange,
}: {
    order: AdminOrder;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const t = useTranslations("Orders.record.unlock");
    const update = useUpdateOrderHeader();
    const inputId = useId();
    const [typed, setTyped] = useState("");
    const submit = () =>
        runWithToast(
            () => update.mutateAsync({ id: order.id, is_locked: false }),
            { success: t("done"), error: t("failed") },
            { rethrow: true },
        ).then(
            () => {
                setTyped("");
                onOpenChange(false);
            },
            () => undefined,
        );
    return (
        <DialogRoot open={open} onOpenChange={onOpenChange}>
            <DialogContent size="sm">
                <DialogHeader>
                    <DialogTitle>{t("title")}</DialogTitle>
                    <DialogDescription>{t("body", { word: UNLOCK_WORD })}</DialogDescription>
                </DialogHeader>
                <DialogBody>
                    <Field label={t("label", { word: UNLOCK_WORD })} htmlFor={inputId}>
                        <Input
                            id={inputId}
                            dir="ltr"
                            autoComplete="off"
                            value={typed}
                            onChange={(event) => setTyped(event.target.value)}
                        />
                    </Field>
                </DialogBody>
                <DialogFooter>
                    <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                        {t("cancel")}
                    </Button>
                    <Button
                        type="button"
                        variant="primary"
                        tone="danger"
                        disabled={typed.trim().toUpperCase() !== UNLOCK_WORD}
                        isLoading={update.isPending}
                        onClick={() => void submit()}
                    >
                        {t("confirm")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </DialogRoot>
    );
}

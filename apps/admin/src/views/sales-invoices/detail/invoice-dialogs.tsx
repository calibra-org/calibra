"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Field } from "#/components/record/field";
import { SettingRow } from "#/components/record/setting-row";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { runWithToast } from "#/lib/mutation-toast";
import {
    type SalesInvoice,
    useCancelSalesInvoice,
    useDeleteSalesInvoice,
    useRenewSalesInvoice,
    useRotateSalesInvoiceLink,
} from "#/lib/queries/sales-invoices";

import { ValidityField } from "../editor/side-cards";
import { InvoiceGatewayWarning } from "../shared/gateway-warning";

/** `SalesInvoiceCancelRequest.reason`. */
const CANCEL_REASON_MAX = 300;

export type InvoiceDialog = "renew" | "rotate" | "cancel" | "delete";

/** The detail's confirmations; each one closes only when the API accepted it. */
export function InvoiceDialogs({
    invoice,
    open,
    onClose,
    onDeleted,
}: {
    invoice: SalesInvoice;
    open: InvoiceDialog | null;
    onClose: () => void;
    onDeleted: () => void;
}) {
    const t = useTranslations("SalesInvoices.dialogs");
    const rotate = useRotateSalesInvoiceLink();
    const remove = useDeleteSalesInvoice();
    const change = (next: boolean) => {
        if (!next) onClose();
    };
    return (
        <>
            <RenewDialog invoice={invoice} open={open === "renew"} onOpenChange={change} />
            <CancelDialog invoice={invoice} open={open === "cancel"} onOpenChange={change} />
            <ConfirmDialog
                open={open === "rotate"}
                onOpenChange={change}
                title={t("rotate.title")}
                description={t("rotate.body")}
                confirmLabel={t("rotate.confirm")}
                cancelLabel={t("cancel")}
                tone="warning"
                onConfirm={() =>
                    runWithToast(
                        () => rotate.mutateAsync({ id: invoice.id }),
                        { success: t("rotate.done"), error: t("failed") },
                        { rethrow: true },
                    )
                }
            />
            <ConfirmDialog
                open={open === "delete"}
                onOpenChange={change}
                title={t("delete.title")}
                description={t("delete.body")}
                confirmLabel={t("delete.confirm")}
                cancelLabel={t("cancel")}
                tone="danger"
                onConfirm={() =>
                    runWithToast(
                        () => remove.mutateAsync(invoice.id),
                        { success: t("delete.done"), error: t("failed") },
                        { rethrow: true },
                    ).then(onDeleted)
                }
            />
        </>
    );
}

interface DialogProps {
    invoice: SalesInvoice;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

function RenewDialog({ invoice, open, onOpenChange }: DialogProps) {
    const t = useTranslations("SalesInvoices.dialogs");
    const renew = useRenewSalesInvoice();
    const smsAvailable = !invoice.warnings.some((warning) => warning.code === "sms_unavailable");
    const [hours, setHours] = useState(invoice.validity_hours);
    const [sms, setSms] = useState(true);
    const submit = () =>
        void runWithToast(
            () => renew.mutateAsync({ id: invoice.id, body: { validity_hours: hours, sms: sms && smsAvailable } }),
            { success: t("renew.done"), error: t("failed") },
            { rethrow: true },
        ).then(
            () => onOpenChange(false),
            () => undefined,
        );
    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
            title={t("renew.title")}
            description={t("renew.body")}
            footer={
                <>
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={renew.isPending}>
                        {t("cancel")}
                    </Button>
                    <Button variant="primary" onClick={submit} isLoading={renew.isPending}>
                        {t("renew.confirm")}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-4">
                <InvoiceGatewayWarning invoice={invoice} />
                <Field label={t("renew.validity")} htmlFor="invoice-renew-validity">
                    <ValidityField id="invoice-renew-validity" value={hours} onChange={setHours} />
                </Field>
                <SettingRow
                    htmlFor="invoice-renew-sms"
                    label={t("renew.sms")}
                    hint={smsAvailable ? undefined : t("renew.smsUnavailable")}
                    control={
                        <Switch
                            id="invoice-renew-sms"
                            checked={sms && smsAvailable}
                            disabled={!smsAvailable}
                            onCheckedChange={(checked) => setSms(checked === true)}
                        />
                    }
                />
            </div>
        </Dialog>
    );
}

function CancelDialog({ invoice, open, onOpenChange }: DialogProps) {
    const t = useTranslations("SalesInvoices.dialogs");
    const cancel = useCancelSalesInvoice();
    const [reason, setReason] = useState("");
    const submit = () =>
        void runWithToast(
            () => cancel.mutateAsync({ id: invoice.id, body: { reason: reason.trim() === "" ? null : reason.trim() } }),
            { success: t("cancelInvoice.done"), error: t("failed") },
            { rethrow: true },
        ).then(
            () => onOpenChange(false),
            () => undefined,
        );
    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
            title={t("cancelInvoice.title")}
            description={t("cancelInvoice.body")}
            footer={
                <>
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={cancel.isPending}>
                        {t("cancel")}
                    </Button>
                    <Button variant="primary" tone="danger" onClick={submit} isLoading={cancel.isPending}>
                        {t("cancelInvoice.confirm")}
                    </Button>
                </>
            }
        >
            <Field label={t("cancelInvoice.reason")} htmlFor="invoice-cancel-reason" hint={t("cancelInvoice.reasonHint")}>
                <Textarea
                    id="invoice-cancel-reason"
                    rows={2}
                    maxLength={CANCEL_REASON_MAX}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                />
            </Field>
        </Dialog>
    );
}

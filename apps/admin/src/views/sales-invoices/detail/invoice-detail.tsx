"use client";

import { useTabTitle } from "@raayti/panel-kit/tab";
import type { Locale } from "@raayti/shared/i18n";
import { titleParts } from "@raayti/shared/tab";
import { useLocale, useNow, useTranslations } from "next-intl";
import { type ComponentProps, type ReactNode, useState } from "react";

import { LeaveGuardBoundary } from "#/components/record/leave-guard";
import { RecordBanner } from "#/components/record/next-step";
import { RecordCard } from "#/components/record/record-card";
import { type RecordMenuItem, RecordOverflowMenu } from "#/components/record/record-header";
import { RecordPage } from "#/components/record/record-page";
import { RecordPageSkeleton } from "#/components/record/record-skeleton";
import { RecordLoadError, RecordNotFound } from "#/components/record/record-states";
import { Button } from "#/components/ui/button";
import { useCopyToClipboard } from "#/components/ui/data-grid/cells";
import { toast } from "#/components/ui/toast";
import { CircleSlash, Copy, FileDown, Link2, RefreshCw, Trash2, Undo2 } from "#/icons";
import { formatNumber } from "#/lib/format";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { runWithToast } from "#/lib/mutation-toast";
import { proxyErrorStatus } from "#/lib/queries/api-client";
import {
    type SalesInvoice,
    type SalesInvoiceSettings,
    useCheckSalesInvoicePayment,
    useDuplicateSalesInvoice,
    useFetchSalesInvoiceLink,
    useSalesInvoice,
    useSalesInvoiceSettings,
} from "#/lib/queries/sales-invoices";
import { routes } from "#/lib/routes";

import { InvoiceEditorAside, InvoiceEditorMain, InvoicePhoneBar, useBlockerText } from "../editor/editor-parts";
import { type InvoiceEditor, useInvoiceEditor } from "../editor/use-invoice-editor";
import { useWarmInvoicePdf } from "../export/use-warm-invoice-pdf";
import { InvoiceBuyerView, InvoiceLinesView, InvoiceNotesView, InvoiceShippingView } from "../shared/document-view";
import { InvoiceGatewayWarning } from "../shared/gateway-warning";
import { invoiceTitle, remainingText } from "../shared/invoice-display";
import { InvoiceStatusBadges } from "../shared/invoice-status";
import { InvoiceTotals, storedTotals } from "../shared/invoice-totals";
import { salesInvoicePdfSheet, salesInvoiceSendSheet, salesInvoiceVersionSheet } from "../shared/sheets-definition";

import { InvoiceHistoryCard } from "./history-card";
import { type InvoiceDialog, InvoiceDialogs } from "./invoice-dialogs";
import { InvoicePaymentCard } from "./payment-card";

/** `/invoices/[id]`: the document in place, whatever its state (§6.5). */
export function InvoiceDetail({ id }: { id: number }) {
    const t = useTranslations("SalesInvoices");
    const query = useSalesInvoice(id, { live: true });
    const settings = useSalesInvoiceSettings();
    const back = { href: routes.salesInvoices.list.generate(), label: t("editor.back") };

    if (query.data !== undefined && settings.data !== undefined) {
        return <InvoiceRecord key={query.data.id} invoice={query.data} settings={settings.data} />;
    }
    if (query.isError && proxyErrorStatus(query.error) === 404) {
        return <RecordNotFound resource={t("detail.resource")} backHref={back.href} backLabel={back.label} />;
    }
    if (query.isError || settings.isError) {
        return (
            <RecordPage
                archetype="split"
                header={{ title: t("detail.resource"), back }}
                main={
                    <RecordLoadError
                        onRetry={() => {
                            void query.refetch();
                            void settings.refetch();
                        }}
                        isRetrying={query.isRefetching || settings.isRefetching}
                    />
                }
            />
        );
    }
    return <RecordPageSkeleton archetype="split" mainCards={4} asideCards={2} />;
}

function InvoiceRecord({ invoice, settings }: { invoice: SalesInvoice; settings: SalesInvoiceSettings }) {
    const t = useTranslations("SalesInvoices");
    const locale = useLocale() as Locale;
    const router = useRouter();
    const editor = useInvoiceEditor({ invoice, settings });
    const [dialog, setDialog] = useState<InvoiceDialog | null>(null);
    const closed = invoice.state === "paid" || invoice.state === "cancelled";
    useTabTitle(
        titleParts(
            invoiceTitle(invoice, t as never, locale).replace("#", ""),
            invoice.state === "draft" ? null : t(`status.${invoice.refunded ? "refunded" : invoice.state}`),
        ),
    );
    /** Unsaved edits stay on screen while the customer pays, so nothing typed disappears under the member. */
    const readOnly = closed || (invoice.state === "paying" && !editor.dirty);

    return (
        <LeaveGuardBoundary guard={editor.guard}>
            <RecordPage
                archetype="split"
                header={{
                    title: invoiceTitle(invoice, t as never, locale),
                    back: { href: routes.salesInvoices.list.generate(), label: t("editor.back") },
                    badges: <InvoiceStatusBadges state={invoice.state} refunded={invoice.refunded} />,
                    subtitle: <InvoiceFacts invoice={invoice} />,
                    overflow: <InvoiceMenu invoice={invoice} editor={editor} onDialog={setDialog} />,
                    actions: closed ? undefined : <SecondaryActions invoice={invoice} editor={editor} />,
                    primaryAction: (
                        <span className={readOnly ? "contents" : "hidden md:contents"}>
                            <PrimaryAction invoice={invoice} editor={editor} onRenew={() => setDialog("renew")} />
                        </span>
                    ),
                }}
                banner={<InvoiceBanner invoice={invoice} />}
                main={
                    readOnly ? (
                        <>
                            <InvoiceBuyerView content={invoice} />
                            <InvoiceLinesView content={invoice} />
                            <InvoiceShippingView content={invoice} />
                            <InvoiceNotesView customer={invoice.notes_customer} internal={invoice.notes_internal} />
                        </>
                    ) : (
                        <InvoiceEditorMain editor={editor} taxRateBp={settings.tax_rate_bp} />
                    )
                }
                aside={
                    <>
                        {readOnly ? <StoredTotals invoice={invoice} /> : <InvoiceEditorAside editor={editor} />}
                        {invoice.status === "draft" ? null : <InvoicePaymentCard invoice={invoice} />}
                    </>
                }
                activity={<InvoiceHistoryCard invoice={invoice} />}
            >
                {readOnly ? null : (
                    <InvoicePhoneBar editor={editor}>
                        <PrimaryAction invoice={invoice} editor={editor} onRenew={() => setDialog("renew")} />
                    </InvoicePhoneBar>
                )}
                <InvoiceDialogs
                    invoice={invoice}
                    open={dialog}
                    onClose={() => setDialog(null)}
                    onDeleted={() => void editor.guard.leave(() => router.replace(routes.salesInvoices.list.generate() as never))}
                />
            </RecordPage>
            <salesInvoiceSendSheet.Host />
            <salesInvoiceVersionSheet.Host />
            <salesInvoicePdfSheet.Host />
        </LeaveGuardBoundary>
    );
}

/** «دیده‌شده ۲ بار · ۳۱ ساعت مانده»: what the badge does not say. */
function InvoiceFacts({ invoice }: { invoice: SalesInvoice }) {
    const t = useTranslations("SalesInvoices");
    const locale = useLocale() as Locale;
    const now = useNow({ updateInterval: 60_000 });
    const facts: string[] = [];
    if (invoice.view.count > 0) facts.push(t("seen.times", { count: formatNumber(invoice.view.count, locale) }));
    else if (invoice.state === "open") facts.push(t("seen.never"));
    if (invoice.state === "open" || invoice.state === "paying" || invoice.state === "expired") {
        const left = remainingText(invoice.expires_at, now.getTime(), t as never, locale);
        if (left !== null) facts.push(left);
    }
    if (invoice.created_via === "mcp") facts.push(t("aiDraft"));
    return facts.length === 0 ? null : <span className="tabular-nums">{facts.join(" · ")}</span>;
}

function InvoiceBanner({ invoice }: { invoice: SalesInvoice }) {
    const t = useTranslations("SalesInvoices.detail");
    if (invoice.state === "paying") return <RecordBanner tone="warning">{t("payingBanner")}</RecordBanner>;
    if (invoice.state === "paid" || invoice.state === "cancelled") return null;
    return (
        <>
            <InvoiceGatewayWarning invoice={invoice} />
            {invoice.state === "open" ? <RecordBanner tone="info">{t("openBanner")}</RecordBanner> : null}
        </>
    );
}

function StoredTotals({ invoice }: { invoice: SalesInvoice }) {
    const t = useTranslations("SalesInvoices.totals");
    return (
        <RecordCard title={t("title")}>
            <InvoiceTotals
                totals={storedTotals(invoice.totals)}
                taxEnabled={invoice.tax_enabled}
                pricesIncludeTax={invoice.prices_include_tax}
                hasShipping={invoice.shipping.mode !== "none"}
            />
        </RecordCard>
    );
}

/** The page's one primary, whichever state's step it carries. */
function NextStepButton(props: ComponentProps<typeof Button>) {
    return <Button variant="primary" size="sm" {...props} />;
}

/** One next step per state. Unsaved edits of a document the customer already has come first: save them. */
function PrimaryAction({
    invoice,
    editor,
    onRenew,
}: {
    invoice: SalesInvoice;
    editor: InvoiceEditor;
    onRenew: () => void;
}): ReactNode {
    const t = useTranslations("SalesInvoices.actions");
    const editorT = useTranslations("SalesInvoices.editor");
    const blockerText = useBlockerText();
    const openSend = salesInvoiceSendSheet.useOpen();
    const check = useCheckSalesInvoicePayment();

    if (invoice.state === "paid") {
        if (invoice.order === null) return null;
        return (
            <NextStepButton render={<Link href={routes.orders.detail.generate({ id: invoice.order.id }) as never} />}>
                {t("viewOrder")}
            </NextStepButton>
        );
    }
    if (invoice.state === "cancelled") return null;
    if (invoice.state === "paying") {
        const run = async () => {
            const done = await runWithToast(() => check.mutateAsync({ id: invoice.id }), { error: t("checkFailed") });
            if (done === undefined) return;
            const state = done.data.state;
            toast.add({
                title: t(state === "paying" ? "checkPending" : `checked.${state === "paid" ? "paid" : "unpaid"}`),
                timeout: 4000,
                data: { tone: state === "paid" ? "success" : "info" },
            });
        };
        return (
            <NextStepButton isLoading={check.isPending} onClick={() => void run()}>
                {t("checkPayment")}
            </NextStepButton>
        );
    }
    if (editor.dirty && invoice.status === "open") {
        const reason = editor.saveBlocker === null ? null : blockerText(editor.saveBlocker);
        const save = async () => {
            const saved = await editor.save();
            if (saved === null) return;
            toast.add({
                title: editorT("saved"),
                timeout: 8000,
                data: {
                    tone: "success",
                    ...(saved.state === "open"
                        ? { action: { label: t("resendSms"), onAction: () => openSend({ id: saved.id }) } }
                        : {}),
                },
            });
        };
        return (
            <NextStepButton
                disabledReason={reason}
                isLoading={editor.saving}
                onClick={() => void save()}
                data-testid="invoice-save"
            >
                {t("saveChanges")}
            </NextStepButton>
        );
    }
    if (invoice.state === "expired") {
        return <NextStepButton onClick={onRenew}>{t("renew")}</NextStepButton>;
    }
    const reason = editor.sendBlocker === null ? null : blockerText(editor.sendBlocker);
    const send = async () => {
        const saved = await editor.save();
        if (saved !== null) openSend({ id: saved.id });
    };
    return (
        <NextStepButton disabledReason={reason} isLoading={editor.saving} onClick={() => void send()} data-testid="invoice-send">
            {t(invoice.state === "draft" ? "send" : "resend")}
        </NextStepButton>
    );
}

function SecondaryActions({ invoice, editor }: { invoice: SalesInvoice; editor: InvoiceEditor }) {
    const t = useTranslations("SalesInvoices.actions");
    const editorT = useTranslations("SalesInvoices.editor");
    const blockerText = useBlockerText();
    if (!editor.dirty) return null;
    if (invoice.status !== "draft") {
        return (
            <Button variant="outline" size="sm" onClick={editor.discard} disabled={editor.saving}>
                {t("discard")}
            </Button>
        );
    }
    const reason = editor.saveBlocker === null ? null : blockerText(editor.saveBlocker);
    const save = async () => {
        if ((await editor.save()) !== null) {
            toast.add({ title: editorT("draftSaved"), timeout: 2500, data: { tone: "success" } });
        }
    };
    return (
        <Button
            variant="outline"
            size="sm"
            disabled={editor.saving}
            disabledReason={reason}
            onClick={() => void save()}
            data-testid="invoice-save-draft"
        >
            {t("saveDraft")}
        </Button>
    );
}

function InvoiceMenu({
    invoice,
    editor,
    onDialog,
}: {
    invoice: SalesInvoice;
    editor: InvoiceEditor;
    onDialog: (dialog: InvoiceDialog) => void;
}) {
    const t = useTranslations("SalesInvoices.actions");
    const editorT = useTranslations("SalesInvoices.editor");
    const detailT = useTranslations("SalesInvoices.detail");
    const blockedT = useTranslations("SalesInvoices.blocked");
    const router = useRouter();
    const openPdf = salesInvoicePdfSheet.useOpen();
    const warmPdf = useWarmInvoicePdf(invoice);
    const copy = useCopyToClipboard();
    const fetchLink = useFetchSalesInvoiceLink();
    const duplicate = useDuplicateSalesInvoice();
    const { state } = invoice;
    const paying = state === "paying";
    const reachable = state === "open" || paying;
    const blockerText = useBlockerText();
    const saveReason = editor.saveBlocker === null ? undefined : blockerText(editor.saveBlocker);
    const pdfReason = (() => {
        const lines = state === "draft" ? editor.form.lines : invoice.lines;
        if (lines.length === 0) return blockedT("noLines");
        return state === "draft" && editor.dirty ? saveReason : undefined;
    })();

    const copyLink = () => void runWithToast(async () => copy((await fetchLink(invoice.id)).url), { error: t("copyLinkFailed") });
    const makeCopy = async () => {
        const copied = await runWithToast(() => duplicate.mutateAsync({ id: invoice.id }), {
            success: t("duplicated"),
            error: t("duplicateFailed"),
        });
        if (copied === undefined) return;
        router.push(routes.salesInvoices.detail.generate({ id: copied.data.id }) as never);
    };
    /** A draft prints what is on screen, so its edits are saved first; any other state prints what the customer has. */
    const exportPdf = async () => {
        if (state === "draft" && editor.dirty && (await editor.save()) === null) return;
        openPdf({ id: invoice.id });
    };
    const saveDraft = async () => {
        if ((await editor.save()) !== null) {
            toast.add({ title: editorT("draftSaved"), timeout: 2500, data: { tone: "success" } });
        }
    };

    const folded: RecordMenuItem[] =
        editor.dirty && invoice.status === "draft"
            ? [
                  {
                      id: "save",
                      label: t("saveDraft"),
                      disabled: saveReason !== undefined,
                      description: saveReason,
                      onSelect: () => void saveDraft(),
                  },
              ]
            : editor.dirty
              ? [{ id: "discard", label: t("discard"), icon: <Undo2 />, onSelect: editor.discard }]
              : [];

    const items: (RecordMenuItem | false)[] = [
        reachable && { id: "copy-link", label: t("copyLink"), icon: <Link2 />, onSelect: copyLink },
        {
            id: "pdf",
            label: t("exportPdf"),
            description: pdfReason ?? (editor.dirty && state !== "draft" ? detailT("pdfUnsavedNote") : undefined),
            icon: <FileDown />,
            disabled: pdfReason !== undefined,
            /** An edited draft is saved first, which makes it another document. */
            onIntent: state === "draft" && editor.dirty ? undefined : warmPdf,
            onSelect: () => void exportPdf(),
        },
        state === "open" && {
            id: "renew",
            label: t("renew"),
            description: editor.dirty ? detailT("unsavedReason") : undefined,
            icon: <RefreshCw />,
            disabled: editor.dirty,
            onSelect: () => onDialog("renew"),
        },
        reachable && {
            id: "rotate",
            label: t("rotateLink"),
            description: paying ? detailT("payingReason") : undefined,
            icon: <Link2 />,
            disabled: paying,
            onSelect: () => onDialog("rotate"),
        },
        { id: "duplicate", label: t("duplicate"), icon: <Copy />, onSelect: () => void makeCopy() },
        (reachable || state === "expired") && {
            id: "cancel",
            label: t("cancelInvoice"),
            description: paying ? detailT("payingReason") : undefined,
            icon: <CircleSlash />,
            tone: "danger" as const,
            separatorBefore: true,
            disabled: paying,
            onSelect: () => onDialog("cancel"),
        },
        state === "draft" && {
            id: "delete",
            label: t("deleteDraft"),
            icon: <Trash2 />,
            tone: "danger" as const,
            separatorBefore: true,
            onSelect: () => onDialog("delete"),
        },
    ];
    return <RecordOverflowMenu folded={folded} items={items.filter((item): item is RecordMenuItem => item !== false)} />;
}

"use client";

import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { LeaveGuardBoundary } from "#/components/record/leave-guard";
import { RecordOverflowMenu } from "#/components/record/record-header";
import { RecordPage } from "#/components/record/record-page";
import { RecordPageSkeleton } from "#/components/record/record-skeleton";
import { RecordLoadError } from "#/components/record/record-states";
import { Button } from "#/components/ui/button";
import { toast } from "#/components/ui/toast";
import { useRouter } from "#/lib/i18n/navigation";
import { type SalesInvoice, type SalesInvoiceSettings, useSalesInvoiceSettings } from "#/lib/queries/sales-invoices";
import { routes } from "#/lib/routes";

import { salesInvoicePdfSheet, salesInvoiceSendSheet } from "../shared/sheets-definition";

import { InvoiceEditorAside, InvoiceEditorMain, InvoicePhoneBar, useBlockerText, WithReason } from "./editor-parts";
import { useInvoiceEditor } from "./use-invoice-editor";

/** `/invoices/new`: waits for the shop's defaults, then mounts the editor over them. */
export function NewInvoice() {
    const t = useTranslations("SalesInvoices");
    const settings = useSalesInvoiceSettings();
    if (settings.isPending) return <RecordPageSkeleton archetype="split" mainCards={4} asideCards={2} />;
    if (settings.data === undefined) {
        return (
            <RecordPage
                archetype="split"
                header={{
                    title: t("editor.newTitle"),
                    back: { href: routes.salesInvoices.list.generate(), label: t("editor.back") },
                }}
                main={<RecordLoadError onRetry={() => void settings.refetch()} isRetrying={settings.isRefetching} />}
            />
        );
    }
    return <NewInvoiceForm settings={settings.data} />;
}

function NewInvoiceForm({ settings }: { settings: SalesInvoiceSettings }) {
    const t = useTranslations("SalesInvoices");
    const router = useRouter();
    const preset = Number(useSearchParams()?.get("customer") ?? "");
    const editor = useInvoiceEditor({
        invoice: null,
        settings,
        presetCustomerId: Number.isSafeInteger(preset) && preset > 0 ? preset : null,
    });
    const [busy, setBusy] = useState<"send" | "draft" | "pdf" | null>(null);
    const blockerText = useBlockerText();

    /** After the first save the document has its own page; Back goes to the list, not to an empty form. */
    const open = (saved: SalesInvoice, sheet: string) =>
        editor.guard.leave(() => router.replace(`${routes.salesInvoices.detail.generate({ id: saved.id })}${sheet}` as never));

    const submit = async (mode: "send" | "draft") => {
        setBusy(mode);
        const saved = await editor.save();
        if (saved === null) return setBusy(null);
        if (mode === "draft") toast.add({ title: t("editor.draftSaved"), timeout: 2500, data: { tone: "success" } });
        await open(saved, mode === "send" ? `?sheets=${salesInvoiceSendSheet.entry({ id: saved.id })}` : "");
    };
    /** The export needs a document to print, so the draft is saved first and the sheet opens over its page. */
    const exportPdf = async () => {
        setBusy("pdf");
        const saved = await editor.save();
        if (saved === null) return setBusy(null);
        await open(saved, `?sheets=${salesInvoicePdfSheet.entry({ id: saved.id })}`);
    };

    const sendReason = editor.sendBlocker === null ? null : blockerText(editor.sendBlocker);
    const saveReason = editor.saveBlocker === null ? null : blockerText(editor.saveBlocker);
    const send = (
        <WithReason reason={sendReason}>
            <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={sendReason !== null || busy !== null}
                isLoading={busy === "send"}
                onClick={() => void submit("send")}
                data-testid="invoice-send"
            >
                {t("actions.send")}
            </Button>
        </WithReason>
    );

    return (
        <LeaveGuardBoundary guard={editor.guard}>
            <RecordPage
                archetype="split"
                header={{
                    title: t("editor.newTitle"),
                    back: { href: routes.salesInvoices.list.generate(), label: t("editor.back") },
                    overflow: (
                        <span className="contents md:hidden">
                            <RecordOverflowMenu
                                items={[]}
                                folded={[
                                    {
                                        id: "draft",
                                        label: t("actions.saveDraft"),
                                        disabled: saveReason !== null || busy !== null,
                                        onSelect: () => void submit("draft"),
                                    },
                                    {
                                        id: "pdf",
                                        label: t("actions.exportPdf"),
                                        disabled: saveReason !== null || busy !== null || editor.form.lines.length === 0,
                                        onSelect: () => void exportPdf(),
                                    },
                                ]}
                            />
                        </span>
                    ),
                    actions: (
                        <>
                            <WithReason reason={saveReason ?? (editor.form.lines.length === 0 ? t("blocked.noLines") : null)}>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    disabled={saveReason !== null || busy !== null || editor.form.lines.length === 0}
                                    isLoading={busy === "pdf"}
                                    onClick={() => void exportPdf()}
                                >
                                    {t("actions.exportPdf")}
                                </Button>
                            </WithReason>
                            <WithReason reason={saveReason}>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={saveReason !== null || busy !== null}
                                    isLoading={busy === "draft"}
                                    onClick={() => void submit("draft")}
                                >
                                    {t("actions.saveDraft")}
                                </Button>
                            </WithReason>
                        </>
                    ),
                    primaryAction: <span className="hidden md:contents">{send}</span>,
                }}
                main={<InvoiceEditorMain editor={editor} taxRateBp={settings.tax_rate_bp} focusPhone locked={busy !== null} />}
                aside={<InvoiceEditorAside editor={editor} locked={busy !== null} />}
            >
                <InvoicePhoneBar editor={editor}>{send}</InvoicePhoneBar>
            </RecordPage>
        </LeaveGuardBoundary>
    );
}

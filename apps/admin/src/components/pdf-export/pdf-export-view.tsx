"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useCallback, useEffect, useState, useSyncExternalStore } from "react";

import { PdfViewer, preloadPdfViewer } from "#/components/pdf-viewer";
import { Button } from "#/components/ui/button";
import { SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "#/components/ui/sheet";
import { Download, ExternalLink, FileText, Printer, RefreshCw } from "#/icons";
import { SheetBackButton, useIsTopSheet } from "#/lib/sheets";

import { type PdfLayout } from "./layout-thumb";
import { type PdfChoice, PdfChoicePicker } from "./pdf-choice-picker";
import { PdfMaking } from "./pdf-making";
import { printPdf } from "./print-pdf";
import { type PdfPreview, usePdfFile } from "./use-pdf-file";

/** This module loads when the sheet opens: the viewer then downloads beside the PDF, not after it. */
preloadPdfViewer();

interface PdfExportViewProps<L extends PdfLayout> {
    title: string;
    description: ReactNode;
    /** The heading over the choices. */
    pickerLabel: string;
    choices: readonly PdfChoice<L>[];
    value: L;
    onChange: (value: L) => void;
    /** Under the choices, from `md` up. */
    note?: ReactNode;
    /** The proxy URL of a choice's document. */
    urlFor: (value: L) => string;
    /** Changes when the record does, so an edited one is made again. */
    revision: string;
    filename: string;
    testId: string;
}

/**
 * The body of every PDF export sheet: pick a document or layout, see the real file, then download it,
 * print it (Ctrl / ⌘ + P) or open it in a tab (`docs/invoices.md` §8.7).
 */
export function PdfExportView<L extends PdfLayout>(props: PdfExportViewProps<L>) {
    const t = useTranslations("PdfExport");
    const url = props.urlFor(props.value);
    const { preview, prepare } = usePdfFile(url, props.revision);
    const canPrint = useCanPrintPdf();
    const isTop = useIsTopSheet();
    const file = preview.state === "ready" ? preview.url : null;
    /** Why open, print and download wait: the PDF is still being made, or it could not be. */
    const fileReason = file !== null ? undefined : preview.state === "failed" ? preview.message : t("making.title");
    const chosen = props.choices.find((choice) => choice.value === props.value);

    const download = () => {
        if (file === null) return;
        const anchor = document.createElement("a");
        anchor.href = file;
        anchor.download = props.filename;
        anchor.click();
    };
    const openTab = () => {
        if (file !== null) window.open(file, "_blank", "noopener");
    };
    const print = () => {
        if (file !== null) printPdf(file, openTab);
    };

    useEffect(() => {
        if (!isTop || !canPrint) return;
        /** Without this the shortcut prints the dashboard behind the sheet. */
        const onKeyDown = (event: KeyboardEvent) => {
            if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.key.toLowerCase() !== "p") return;
            event.preventDefault();
            if (file !== null) printPdf(file, () => window.open(file, "_blank", "noopener"));
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [isTop, canPrint, file]);

    return (
        <>
            <SheetHeader>
                <div className="flex min-w-0 items-center gap-1">
                    <SheetBackButton />
                    <SheetTitle>{props.title}</SheetTitle>
                </div>
                <SheetDescription>{props.description}</SheetDescription>
            </SheetHeader>
            <div className="flex min-h-0 flex-1 flex-col md:flex-row">
                <PdfChoicePicker
                    label={props.pickerLabel}
                    choices={props.choices}
                    value={props.value}
                    onChange={props.onChange}
                    onIntent={(value) => prepare(props.urlFor(value))}
                    note={props.note}
                    testId={props.testId}
                />
                <div className="flex min-h-80 min-w-0 flex-1 flex-col bg-inset" data-testid={`${props.testId}-preview`}>
                    <PreviewPane
                        preview={preview}
                        key={url}
                        layout={props.value}
                        title={t("previewTitle", { template: chosen?.name ?? "" })}
                        onOpen={openTab}
                    />
                </div>
            </div>
            <SheetFooter className="flex-wrap">
                <Button variant="ghost" disabledReason={fileReason} onClick={openTab}>
                    <ExternalLink aria-hidden="true" />
                    {t("openTab")}
                </Button>
                {canPrint ? (
                    <Button disabledReason={fileReason} onClick={print}>
                        <Printer aria-hidden="true" />
                        {t("print")}
                    </Button>
                ) : null}
                <Button
                    variant="primary"
                    isLoading={preview.state === "loading"}
                    disabledReason={fileReason}
                    onClick={download}
                    data-testid={`${props.testId}-download`}
                >
                    <Download aria-hidden="true" />
                    {t("download")}
                </Button>
            </SheetFooter>
        </>
    );
}

interface PreviewPaneProps {
    preview: PdfPreview;
    layout: PdfLayout;
    title: string;
    onOpen: () => void;
}

function PreviewPane({ preview, layout, title, onOpen }: PreviewPaneProps) {
    const t = useTranslations("PdfExport");
    /** A file already made opens at once: the page being written would only flash over it. */
    const [instant] = useState(preview.state === "ready");
    const [drawn, setDrawn] = useState(false);
    const onDrawn = useCallback(() => setDrawn(true), []);
    if (preview.state === "failed") {
        return (
            <PreviewNote title={t("failed")} hint={preview.message || t("failedHint")}>
                <Button size="sm" onClick={preview.retry}>
                    <RefreshCw aria-hidden="true" />
                    {t("retry")}
                </Button>
            </PreviewNote>
        );
    }
    return (
        <div className="relative flex min-h-0 flex-1 flex-col" aria-busy={!drawn && !instant}>
            {preview.state === "ready" ? (
                <PdfViewer
                    url={preview.url}
                    title={title}
                    placeholder={null}
                    onDrawn={onDrawn}
                    fallback={
                        <PreviewNote title={t("noViewer")}>
                            <Button size="sm" onClick={onOpen}>
                                <ExternalLink aria-hidden="true" />
                                {t("openFile")}
                            </Button>
                        </PreviewNote>
                    }
                />
            ) : null}
            {instant ? null : <PdfMaking layout={layout} done={drawn} />}
        </div>
    );
}

function PreviewNote({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
    return (
        <div className="m-auto flex max-w-80 flex-col items-center gap-3 p-4 text-center" role="alert">
            <FileText aria-hidden="true" className="size-8 text-muted-foreground" />
            <div className="flex flex-col gap-1">
                <span className="font-medium text-body text-foreground">{title}</span>
                {hint ? <span className="text-muted-foreground text-ui">{hint}</span> : null}
            </div>
            {children}
        </div>
    );
}

/** Whether the browser can print a PDF from inside the page; phones mostly cannot, and share or print the downloaded file. */
function useCanPrintPdf(): boolean {
    return useSyncExternalStore(
        noSubscription,
        () => navigator.pdfViewerEnabled !== false,
        () => true,
    );
}

function noSubscription(): () => void {
    return () => undefined;
}

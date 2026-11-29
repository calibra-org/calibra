"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { type FileRejection, useDropzone } from "react-dropzone";

import { Button } from "#/components/ui/button";
import { Label } from "#/components/ui/label";
import { ChevronDown, Download, FileSpreadsheet, History, TriangleAlert, Upload as UploadIcon } from "#/icons";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { importTemplateUrl } from "#/lib/imports/api";
import { cn } from "#/lib/utils";

const ACCEPTED_MIME = {
    "text/csv": [".csv"],
    "text/plain": [".txt"],
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
};
const MAX_MB = 100;
const MAX_BYTES = MAX_MB * 1024 * 1024;

type Delimiter = "auto" | "," | ";" | "\t";
type Encoding = "auto" | "utf-8" | "windows-1256";

export interface StepUploadProps {
    onFileSelected: (file: File, options: { delimiter: string; encoding: string }) => void;
    isUploading: boolean;
    uploadPercent: number;
    error: string | null;
}

/**
 * Step 1 — get a readable file in, with no decisions asked up front. What the import may change
 * (create / update) is chosen on the review step, where the consequences are visible as numbers.
 * The dropzone has a fixed height: the picked file, the progress bar and any rejection message
 * swap inside reserved slots instead of growing the card.
 */
export function StepUpload({ onFileSelected, isUploading, uploadPercent, error }: StepUploadProps): React.JSX.Element {
    const t = useTranslations("ProductsImport.step1");
    const tCommon = useTranslations("ProductsImport.common");
    const locale = useLocale() as Locale;

    const [advancedOpen, setAdvancedOpen] = useState(false);
    const [delimiter, setDelimiter] = useState<Delimiter>("auto");
    const [encoding, setEncoding] = useState<Encoding>("auto");
    const [picked, setPicked] = useState<{ name: string; size: number } | null>(null);
    const [rejection, setRejection] = useState<string | null>(null);

    const handleFile = useCallback(
        (file: File) => {
            setRejection(null);
            setPicked({ name: file.name, size: file.size });
            onFileSelected(file, { delimiter, encoding });
        },
        [delimiter, encoding, onFileSelected],
    );

    const onDrop = useCallback(
        (accepted: File[], rejected: FileRejection[]) => {
            const file = accepted[0];
            if (file !== undefined) {
                handleFile(file);
                return;
            }
            const code = rejected[0]?.errors[0]?.code;
            if (code === "file-invalid-type" && /\.xls$/i.test(rejected[0]?.file.name ?? "")) setRejection(t("reject.xls"));
            else if (code === "file-too-large") setRejection(t("reject.tooLarge", { mb: formatNumber(MAX_MB, locale) }));
            else if (code === "too-many-files") setRejection(t("reject.tooMany"));
            else if (code !== undefined) setRejection(t("reject.type"));
        },
        [handleFile, locale, t],
    );

    const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
        accept: ACCEPTED_MIME,
        maxFiles: 1,
        maxSize: MAX_BYTES,
        multiple: false,
        noClick: true,
        disabled: isUploading,
        onDrop,
    });

    useEffect(() => {
        const handler = (event: ClipboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (target !== null && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
                return;
            }
            const files = event.clipboardData?.files;
            if (files !== undefined && files.length > 0) {
                event.preventDefault();
                handleFile(files[0]!);
                return;
            }
            const text = event.clipboardData?.getData("text/plain");
            if (typeof text === "string" && text.includes("\n") && /[,;\t]/.test(text)) {
                event.preventDefault();
                const file = new File([text], `pasted-${Date.now()}.csv`, { type: "text/csv" });
                handleFile(file);
            }
        };
        window.addEventListener("paste", handler);
        return () => window.removeEventListener("paste", handler);
    }, [handleFile]);

    const message = error ?? rejection;

    return (
        <article className="rounded-lg border bg-card text-card-foreground shadow-xs">
            <header className="flex flex-wrap items-start justify-between gap-3 border-b p-4 sm:p-5">
                <div className="flex flex-col gap-1">
                    <h2 className="font-semibold text-lg">{t("title")}</h2>
                    <p className="text-muted-foreground text-sm">{t("subtitle")}</p>
                </div>
                <div className="flex items-center gap-1">
                    <Button asChild variant="ghost" size="sm">
                        <a href={importTemplateUrl()} download>
                            <Download aria-hidden />
                            {t("downloadTemplate")}
                        </a>
                    </Button>
                    <Button asChild variant="ghost" size="sm">
                        <Link href={"/products/import/history" as never}>
                            <History aria-hidden />
                            {t("history")}
                        </Link>
                    </Button>
                </div>
            </header>

            <div className="flex flex-col gap-4 p-4 sm:p-5">
                <div
                    {...getRootProps({
                        className: cn(
                            "flex h-64 flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed px-6 text-center transition-colors duration-(--duration-fast)",
                            isDragActive ? "border-primary bg-primary/5" : "border-border",
                            isUploading && "opacity-80",
                        ),
                    })}
                >
                    <input {...getInputProps()} aria-label={t("dropzoneAria")} />
                    <span
                        className={cn(
                            "flex size-12 items-center justify-center rounded-full transition-colors",
                            isDragActive ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground",
                        )}
                    >
                        {picked !== null && isUploading ? (
                            <FileSpreadsheet className="size-6" aria-hidden />
                        ) : (
                            <UploadIcon className="size-6" aria-hidden />
                        )}
                    </span>

                    <div className="flex h-11 flex-col items-center justify-center gap-1">
                        {isUploading && picked !== null ? (
                            <>
                                <bdi className="max-w-80 truncate font-medium text-sm">{picked.name}</bdi>
                                <span className="text-muted-foreground text-xs">
                                    {t("uploading", { percent: formatNumber(uploadPercent, locale) })}
                                </span>
                            </>
                        ) : (
                            <>
                                <p className="font-medium">{isDragActive ? t("dropHere") : t("dropPrompt")}</p>
                                <p className="text-muted-foreground text-xs">
                                    {t("accepted", { mb: formatNumber(MAX_MB, locale) })}
                                </p>
                            </>
                        )}
                    </div>

                    <div className="flex h-9 w-full max-w-xs items-center justify-center">
                        {isUploading ? (
                            <div aria-hidden className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                <div
                                    className="h-full bg-primary transition-[width] duration-300 ease-out motion-reduce:transition-none"
                                    style={{ width: `${uploadPercent}%` }}
                                />
                            </div>
                        ) : (
                            <Button variant="outline" onClick={open}>
                                {t("chooseFile")}
                            </Button>
                        )}
                    </div>
                    {/** The last line doubles as the error slot: a rejection replaces the paste hint at the same height. */}
                    <p role={message !== null ? "alert" : undefined} className="flex min-h-5 items-center gap-1.5 text-xs">
                        {message !== null ? (
                            <>
                                <TriangleAlert className="size-4 shrink-0 text-destructive" aria-hidden />
                                <span className="text-destructive">{message}</span>
                            </>
                        ) : (
                            <span className="text-muted-foreground">{t("pasteHint")}</span>
                        )}
                    </p>
                </div>

                <details
                    className="group rounded-md border"
                    open={advancedOpen}
                    onToggle={(e) => setAdvancedOpen((e.currentTarget as HTMLDetailsElement).open)}
                >
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-md p-3 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 [&::-webkit-details-marker]:hidden">
                        <span className="flex flex-col gap-0.5">
                            <span className="font-medium">{t("advanced.title")}</span>
                            <span className="text-muted-foreground text-xs">{t("advanced.hint")}</span>
                        </span>
                        <ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
                    </summary>
                    <div className="grid grid-cols-1 gap-4 border-t p-4 sm:grid-cols-2">
                        <NativeSelect
                            id="delimiter"
                            label={t("advanced.delimiter")}
                            value={delimiter}
                            onChange={(v) => setDelimiter(v as Delimiter)}
                        >
                            <option value="auto">{tCommon("auto")}</option>
                            <option value=",">{t("advanced.comma")}</option>
                            <option value=";">{t("advanced.semicolon")}</option>
                            <option value={"\t"}>{tCommon("tab")}</option>
                        </NativeSelect>
                        <NativeSelect
                            id="encoding"
                            label={t("advanced.encoding")}
                            value={encoding}
                            onChange={(v) => setEncoding(v as Encoding)}
                        >
                            <option value="auto">{tCommon("auto")}</option>
                            <option value="utf-8">UTF-8</option>
                            <option value="windows-1256">Windows-1256</option>
                        </NativeSelect>
                    </div>
                </details>
            </div>
        </article>
    );
}

function NativeSelect({
    id,
    label,
    value,
    onChange,
    children,
}: {
    id: string;
    label: string;
    value: string;
    onChange: (value: string) => void;
    children: React.ReactNode;
}): React.JSX.Element {
    return (
        <div className="flex flex-col gap-1.5">
            <Label className="text-xs" htmlFor={id}>
                {label}
            </Label>
            <div className="relative">
                <select
                    id={id}
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    className={cn(
                        "h-9 w-full appearance-none rounded-md border bg-background ps-3 pe-9 text-sm shadow-xs outline-none",
                        "hover:border-ring/40 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40",
                    )}
                >
                    {children}
                </select>
                <ChevronDown
                    className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden
                />
            </div>
        </div>
    );
}

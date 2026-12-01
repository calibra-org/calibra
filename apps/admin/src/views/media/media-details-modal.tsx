"use client";

import type { Locale } from "@raayti/shared/i18n";
import { ChevronLeft, ChevronRight, Copy, Download, ExternalLink, Pencil, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button, IconButton } from "#/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { formatDate, formatNumber } from "#/lib/format";
import { mediaVariantUrl } from "#/lib/media-variants";
import type { AdminMedia } from "#/lib/types";
import { cn } from "#/lib/utils";

import { classifyMediaType, formatFileSize, type MediaCategory } from "./types";

interface MediaDetailsModalProps {
    open: boolean;
    row: AdminMedia | null;
    locale: Locale;
    canPrev: boolean;
    canNext: boolean;
    saving: boolean;
    deleting: boolean;
    onClose: () => void;
    onPrev: () => void;
    onNext: () => void;
    onSave: (patch: {
        title?: string | null;
        alt?: string | null;
        caption?: string | null;
        description?: string | null;
    }) => Promise<void>;
    onDelete: () => void;
}

/**
 * Detail modal — built on shadcn `Dialog`. Two-column layout on large screens (preview on the
 * left, metadata + form on the right); collapses to a single column under `lg`. The form
 * auto-saves on blur (debounced through {@link onSave}); the right pane footer mirrors the
 * link cluster from the WordPress media modal — View / Edit details / Download / Delete.
 *
 * The built-in Dialog "Close" button covers the X in the corner. Prev/Next arrows live in our
 * own header below it.
 */
export function MediaDetailsModal({
    open,
    row,
    locale,
    canPrev,
    canNext,
    saving,
    deleting,
    onClose,
    onPrev,
    onNext,
    onSave,
    onDelete,
}: MediaDetailsModalProps) {
    const t = useTranslations("Media.modal");
    const tFields = useTranslations("Media.modal.fields");
    const tMetadata = useTranslations("Media.modal.metadata");
    const tButtons = useTranslations("Media.modal.buttons");
    const tFooter = useTranslations("Media.modal.footerLinks");

    return (
        <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
            <DialogContent className="max-w-5xl">
                <div className="flex items-center gap-2">
                    <IconButton
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={onPrev}
                        disabled={!canPrev}
                        aria-label={t("previousAria")}
                    >
                        <ChevronLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
                    </IconButton>
                    <IconButton
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={onNext}
                        disabled={!canNext}
                        aria-label={t("nextAria")}
                    >
                        <ChevronRight className="size-4 rtl:rotate-180" aria-hidden="true" />
                    </IconButton>
                    <DialogTitle className="text-body">{t("title")}</DialogTitle>
                </div>

                {row === null ? (
                    <MissingState />
                ) : (
                    <Body
                        key={row.id}
                        row={row}
                        locale={locale}
                        saving={saving}
                        deleting={deleting}
                        onSave={onSave}
                        onDelete={onDelete}
                        onClose={onClose}
                        labels={{ t, tFields, tMetadata, tButtons, tFooter }}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

interface BodyProps {
    row: AdminMedia;
    locale: Locale;
    saving: boolean;
    deleting: boolean;
    onSave: MediaDetailsModalProps["onSave"];
    onDelete: () => void;
    onClose: () => void;
    labels: {
        t: ReturnType<typeof useTranslations<"Media.modal">>;
        tFields: ReturnType<typeof useTranslations<"Media.modal.fields">>;
        tMetadata: ReturnType<typeof useTranslations<"Media.modal.metadata">>;
        tButtons: ReturnType<typeof useTranslations<"Media.modal.buttons">>;
        tFooter: ReturnType<typeof useTranslations<"Media.modal.footerLinks">>;
    };
}

function Body({ row, locale, saving, deleting, onSave, onDelete, onClose, labels }: BodyProps) {
    const { t, tFields, tMetadata, tButtons, tFooter } = labels;
    const [title, setTitle] = useState(row.title ?? "");
    const [alt, setAlt] = useState(row.alt ?? "");
    const altRef = useRef<HTMLInputElement>(null);
    /**
     * Land on the alt-text field (the one operators edit most) instead of the close button. The
     * dialog's own initial focus runs before this body mounts, so focus on the next frame.
     */
    useEffect(() => {
        const frame = requestAnimationFrame(() => altRef.current?.focus({ preventScroll: true }));
        return () => cancelAnimationFrame(frame);
    }, [row.id]);
    const [caption, setCaption] = useState(row.caption ?? "");
    const [description, setDescription] = useState(row.description ?? "");

    useEffect(() => {
        setTitle(row.title ?? "");
        setAlt(row.alt ?? "");
        setCaption(row.caption ?? "");
        setDescription(row.description ?? "");
    }, [row]);

    /**
     * Build the patch payload from the four editable fields, dropping ones the operator hasn't
     * touched (so we don't `null`-out values that other workflows may have set).
     */
    const buildPatch = useCallback(() => {
        const patch: { title?: string | null; alt?: string | null; caption?: string | null; description?: string | null } = {};
        if (title !== (row.title ?? "")) patch.title = title.length === 0 ? null : title;
        if (alt !== (row.alt ?? "")) patch.alt = alt.length === 0 ? null : alt;
        if (caption !== (row.caption ?? "")) patch.caption = caption.length === 0 ? null : caption;
        if (description !== (row.description ?? "")) patch.description = description.length === 0 ? null : description;
        return patch;
    }, [title, alt, caption, description, row]);

    const dirty =
        title !== (row.title ?? "") ||
        alt !== (row.alt ?? "") ||
        caption !== (row.caption ?? "") ||
        description !== (row.description ?? "");

    const persistOnBlur = useCallback(
        async (field: "title" | "alt" | "caption" | "description", current: string) => {
            const previous = (row[field] ?? "") as string;
            if (current === previous) return;
            try {
                await onSave({ [field]: current.length === 0 ? null : current });
                toast.add({ title: t("savedToast"), timeout: 2000, data: { tone: "success" } });
            } catch {
                toast.add({ title: t("saveFailedToast"), timeout: 3000, data: { tone: "error" } });
            }
        },
        [row, onSave, t],
    );

    /**
     * Explicit "save changes" path — fires the same `onSave` patch through one round-trip across
     * every dirty field, then closes the modal so the operator sees the saved state reflected in
     * the underlying grid. Pairs with the blur-autosave above; both routes invalidate the same
     * listing cache. We only close on the explicit-save path because blur is fire-and-forget — an
     * operator tabbing between fields shouldn't have the modal disappear underneath them.
     */
    const handleSaveAll = useCallback(async () => {
        const patch = buildPatch();
        if (Object.keys(patch).length === 0) {
            onClose();
            return;
        }
        try {
            await onSave(patch);
            toast.add({ title: t("savedToast"), timeout: 2000, data: { tone: "success" } });
            onClose();
        } catch {
            toast.add({ title: t("saveFailedToast"), timeout: 3000, data: { tone: "error" } });
        }
    }, [buildPatch, onClose, onSave, t]);

    const handleCopyUrl = useCallback(async () => {
        try {
            await navigator.clipboard.writeText(row.url);
            toast.add({ title: t("copyToast"), timeout: 2000, data: { tone: "success" } });
        } catch {
            toast.add({ title: t("saveFailedToast"), timeout: 3000, data: { tone: "error" } });
        }
    }, [row.url, t]);

    const category = classifyMediaType(row.mime);
    /** LRI…PDI keeps "width × height" in reading order inside the RTL metadata grid. */
    const dimensions =
        row.width !== null && row.height !== null
            ? `\u2066${formatNumber(row.width, locale)} × ${formatNumber(row.height, locale)}\u2069`
            : null;

    return (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
            {/** `self-start`: the preview keeps its own height instead of stretching to the form column (no dead space). */}
            <div className="flex flex-col gap-3 lg:self-start">
                <PreviewPane row={row} category={category} previewMissingAlt={t("previewMissingAlt")} />
            </div>

            <div className="flex flex-col gap-4">
                <dl className="grid grid-cols-2 gap-3 rounded-md bg-muted/50 p-3 text-ui">
                    <Metadata label={tMetadata("filename")} value={row.filename} isolate />
                    <Metadata label={tMetadata("filetype")} value={row.mime ?? "—"} mono />
                    {row.sizeBytes !== null && (
                        <Metadata label={tMetadata("filesize")} value={formatFileSize(row.sizeBytes, locale)} />
                    )}
                    {dimensions !== null && <Metadata label={tMetadata("dimensions")} value={dimensions} />}
                    <Metadata
                        label={t("uploadedAt")}
                        value={
                            row.createdAt !== null
                                ? formatDate(row.createdAt, locale, { year: "numeric", month: "long", day: "numeric" })
                                : "—"
                        }
                    />
                    <Metadata label={t("uploadedBy")} value={row.uploadedByUserId === null ? "—" : `#${row.uploadedByUserId}`} />
                </dl>

                <div className="flex flex-col gap-3">
                    <FormField label={tFields("alt")} helper={tFields("altHelper")}>
                        <Input
                            ref={altRef}
                            value={alt}
                            onChange={(event) => setAlt(event.target.value)}
                            onBlur={() => persistOnBlur("alt", alt)}
                        />
                    </FormField>
                    <FormField label={tFields("title")}>
                        <Input
                            value={title}
                            onChange={(event) => setTitle(event.target.value)}
                            onBlur={() => persistOnBlur("title", title)}
                        />
                    </FormField>
                    <FormField label={tFields("caption")}>
                        <Textarea
                            rows={2}
                            value={caption}
                            onChange={(event) => setCaption(event.target.value)}
                            onBlur={() => persistOnBlur("caption", caption)}
                        />
                    </FormField>
                    <FormField label={tFields("description")}>
                        <Textarea
                            rows={3}
                            value={description}
                            onChange={(event) => setDescription(event.target.value)}
                            onBlur={() => persistOnBlur("description", description)}
                        />
                    </FormField>
                    <FormField label={tFields("url")}>
                        <div className="flex items-center gap-1.5">
                            <Input value={row.url} readOnly dir="ltr" className="font-mono text-meta" />
                            <IconButton
                                type="button"
                                variant="outline"
                                className="shrink-0"
                                aria-label={tButtons("copyUrl")}
                                onClick={handleCopyUrl}
                            >
                                <Copy className="size-3.5" aria-hidden="true" />
                            </IconButton>
                        </div>
                    </FormField>

                    <div className="flex items-center justify-end gap-2 border-border border-t pt-3">
                        <Button
                            variant="primary"
                            type="button"
                            size="sm"
                            onClick={handleSaveAll}
                            disabled={!dirty || saving}
                            className="gap-1.5"
                        >
                            {saving ? t("savingButton") : t("saveButton")}
                        </Button>
                    </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-border border-t pt-3 text-meta">
                    <FooterLink icon={ExternalLink} href={row.url} label={tFooter("view")} />
                    <FooterLink icon={Download} href={row.url} label={tFooter("download")} download={row.filename} />
                    <button
                        type="button"
                        onClick={onDelete}
                        disabled={deleting}
                        className={cn(
                            "ms-auto inline-flex items-center gap-1 whitespace-nowrap rounded text-destructive transition-colors hover:text-destructive/80",
                            deleting && "opacity-60",
                        )}
                    >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                        {tFooter("delete")}
                    </button>
                </div>
            </div>
        </div>
    );
}

interface MetadataProps {
    label: string;
    value: string;
    /** A Latin machine string (MIME type): monospace, isolated LTR. */
    mono?: boolean;
    /** A user string that may be Persian or Latin (a filename): UI font, isolated with `<bdi>`. */
    isolate?: boolean;
}

function Metadata({ label, value, mono, isolate }: MetadataProps) {
    return (
        <div className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-meta text-muted-foreground">{label}</dt>
            <dd className={cn("truncate text-start text-foreground", mono === true && "font-mono text-meta")} title={value}>
                {mono === true ? <bdi dir="ltr">{value}</bdi> : isolate === true ? <bdi>{value}</bdi> : value}
            </dd>
        </div>
    );
}

interface FormFieldProps {
    label: string;
    helper?: string;
    children: React.ReactNode;
}

function FormField({ label, helper, children }: FormFieldProps) {
    return (
        <div className="flex flex-col gap-1.5">
            <Label>{label}</Label>
            {children}
            {helper !== undefined && <p className="text-meta text-muted-foreground">{helper}</p>}
        </div>
    );
}

interface FooterLinkProps {
    icon: typeof Pencil;
    href: string;
    label: string;
    download?: string;
}

function FooterLink({ icon: Icon, href, label, download }: FooterLinkProps) {
    return (
        <a
            href={href}
            target={download === undefined ? "_blank" : undefined}
            rel={download === undefined ? "noreferrer" : undefined}
            download={download}
            className="inline-flex items-center gap-1 whitespace-nowrap text-muted-foreground hover:text-foreground"
        >
            <Icon className="size-3.5" aria-hidden="true" />
            {label}
        </a>
    );
}

interface PreviewPaneProps {
    row: AdminMedia;
    category: MediaCategory;
    previewMissingAlt: string;
}

function PreviewPane({ row, category, previewMissingAlt }: PreviewPaneProps) {
    if (category === "image") {
        return (
            <div className="flex items-center justify-center overflow-hidden rounded-lg border border-border bg-muted/40">
                {/* oxlint-disable-next-line nextjs/no-img-element -- external thumbnails, no Next/Image loader configured */}
                <img
                    src={mediaVariantUrl(row, "large")}
                    alt={row.alt ?? row.filename ?? previewMissingAlt}
                    className="max-h-90 w-full object-contain"
                />
            </div>
        );
    }
    if (category === "video") {
        return (
            <div className="flex items-center justify-center overflow-hidden rounded-lg border border-border bg-black">
                <video src={row.url} controls className="max-h-90 w-full">
                    <track kind="captions" />
                </video>
            </div>
        );
    }
    if (category === "audio") {
        return (
            <div className="flex items-center justify-center overflow-hidden rounded-lg border border-border bg-muted/40 p-6">
                <audio src={row.url} controls className="w-full">
                    <track kind="captions" />
                </audio>
            </div>
        );
    }
    return (
        <div className="flex min-h-40 flex-col items-center justify-center gap-1 rounded-lg border border-border bg-muted/40 text-muted-foreground">
            <bdi className="text-ui">{row.filename}</bdi>
            <bdi dir="ltr" className="font-mono text-meta">
                {row.mime ?? ""}
            </bdi>
        </div>
    );
}

function MissingState() {
    const t = useTranslations("Media.modal.missing");
    return (
        <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 text-center text-muted-foreground">
            <h3 className="font-medium text-foreground">{t("title")}</h3>
            <p className="text-ui">{t("description")}</p>
        </div>
    );
}

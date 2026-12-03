"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { CopyField } from "#/components/record/copy-field";
import { Field } from "#/components/record/field";
import { KeyValue, KeyValueList } from "#/components/record/key-value-list";
import { Button, IconButton } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { SheetClose, SheetContent, SheetFooter, SheetRoot, SheetTitle } from "#/components/ui/sheet";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { ChevronDown, ChevronUp, Download, ExternalLink, Trash2, X } from "#/icons";
import { formatDate, formatDateTime, formatNumber } from "#/lib/format";
import { mediaVariantUrl } from "#/lib/media-variants";
import type { AdminMedia } from "#/lib/types";

import { useMedia } from "./queries";
import { classifyMediaType, formatFileSize, type MediaCategory } from "./types";

/** The editable library fields; an empty field clears the stored value. */
export type MediaPatch = { title?: string | null; alt?: string | null; caption?: string | null; description?: string | null };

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
    onSave: (patch: MediaPatch) => Promise<void>;
    onDelete: () => void;
}

/** Keys that never step items: typing, and composite widgets that own the arrows. */
const KEY_IGNORE = 'input, textarea, select, [contenteditable="true"], [role="listbox"], [role="menu"]';

const FIELDS = ["alt", "title", "caption", "description"] as const;
type MediaField = (typeof FIELDS)[number];

/** The PATCH for the fields that differ from the row (an emptied field sends `null`). */
export function mediaPatch(row: Pick<AdminMedia, MediaField>, draft: Record<MediaField, string>): MediaPatch {
    const patch: MediaPatch = {};
    for (const field of FIELDS) {
        const next = draft[field];
        if (next !== (row[field] ?? "")) patch[field] = next.trim().length === 0 ? null : next;
    }
    return patch;
}

/**
 * One media item as a record sheet (560, `docs/detail-pages.md` §4.A «Media item», design-system
 * §6.9): the preview at most 360px tall with no dead space under it, the file's facts (type,
 * dimensions, size, who uploaded it, when, its address to copy), then the alt text, title, caption
 * and description. Nothing saves on blur: the footer's «ذخیره» commits every changed field in one
 * PATCH, beside a ghost «انصراف» and, at the inline start, a ghost «حذف». J / K (or ↑ / ↓) step
 * through the loaded items. `/media/[id]` opens the list with this sheet over it.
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

    useEffect(() => {
        if (!open) return;
        const handler = (event: KeyboardEvent) => {
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            if (event.target instanceof HTMLElement && event.target.closest(KEY_IGNORE) !== null) return;
            const up = event.key === "ArrowUp" || event.key === "k";
            const down = event.key === "ArrowDown" || event.key === "j";
            if (!up && !down) return;
            event.preventDefault();
            if (up && canPrev) onPrev();
            if (down && canNext) onNext();
        };
        /** Capture phase: the dialog popup stops keydown propagation before it reaches `window`. */
        window.addEventListener("keydown", handler, true);
        return () => window.removeEventListener("keydown", handler, true);
    }, [open, canPrev, canNext, onPrev, onNext]);

    return (
        <SheetRoot open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
            <SheetContent side="end" width="35rem" withCloseButton={false} className="overflow-hidden p-0">
                <header className="flex h-12 shrink-0 items-center gap-2 border-border border-b ps-4 pe-2">
                    <SheetTitle
                        render={<span />}
                        className="min-w-0 flex-1 truncate font-semibold text-body"
                        title={row?.filename}
                    >
                        {row === null ? t("title") : <bdi>{row.title || row.filename}</bdi>}
                    </SheetTitle>
                    {row !== null ? (
                        <>
                            <IconButton variant="ghost" size="sm" aria-label={t("openFile")} asChild>
                                <a href={row.url} target="_blank" rel="noreferrer">
                                    <ExternalLink className="size-4" aria-hidden="true" />
                                </a>
                            </IconButton>
                            <IconButton variant="ghost" size="sm" aria-label={t("footerLinks.download")} asChild>
                                <a href={row.url} download={row.filename}>
                                    <Download className="size-4" aria-hidden="true" />
                                </a>
                            </IconButton>
                            <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-border" />
                        </>
                    ) : null}
                    <IconButton
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={onPrev}
                        disabled={!canPrev}
                        aria-label={t("previousAria")}
                        title={t("previousHint")}
                    >
                        <ChevronUp className="size-4" aria-hidden="true" />
                    </IconButton>
                    <IconButton
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={onNext}
                        disabled={!canNext}
                        aria-label={t("nextAria")}
                        title={t("nextHint")}
                    >
                        <ChevronDown className="size-4" aria-hidden="true" />
                    </IconButton>
                    <SheetClose
                        render={(props) => (
                            <IconButton {...props} variant="ghost" size="sm" aria-label={t("closeAria")}>
                                <X className="size-4" aria-hidden="true" />
                            </IconButton>
                        )}
                    />
                </header>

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
                    />
                )}
            </SheetContent>
        </SheetRoot>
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
}

function Body({ row, locale, saving, deleting, onSave, onDelete, onClose }: BodyProps) {
    const t = useTranslations("Media.modal");
    const tFields = useTranslations("Media.modal.fields");
    const tMetadata = useTranslations("Media.modal.metadata");
    const tFooter = useTranslations("Media.modal.footerLinks");
    /** The single-row read names the uploader (the list row only carries the id). */
    const detail = useMedia(row.uploadedByUserId === null ? null : row.id);
    const [draft, setDraft] = useState<Record<MediaField, string>>(() => ({
        alt: row.alt ?? "",
        title: row.title ?? "",
        caption: row.caption ?? "",
        description: row.description ?? "",
    }));
    const altRef = useRef<HTMLInputElement>(null);
    /** Land on the alt text (the field operators edit most) instead of the close button. */
    useEffect(() => {
        const frame = requestAnimationFrame(() => altRef.current?.focus({ preventScroll: true }));
        return () => cancelAnimationFrame(frame);
    }, []);

    const patch = mediaPatch(row, draft);
    const dirty = Object.keys(patch).length > 0;
    const set = (field: MediaField) => (event: { target: { value: string } }) =>
        setDraft((current) => ({ ...current, [field]: event.target.value }));

    const save = async () => {
        if (!dirty) return;
        try {
            await onSave(patch);
            toast.add({ title: t("savedToast"), timeout: 2000, data: { tone: "success" } });
            onClose();
        } catch {
            toast.add({ title: t("saveFailedToast"), timeout: 3000, data: { tone: "error" } });
        }
    };

    const category = classifyMediaType(row.mime);
    /** LRI…PDI keeps "width × height" in reading order inside the RTL facts. */
    const dimensions =
        row.width !== null && row.height !== null
            ? `⁦${formatNumber(row.width, locale)} × ${formatNumber(row.height, locale)}⁩`
            : null;
    const uploader = detail.data?.uploadedBy ?? null;

    return (
        <>
            <form
                id="media-sheet-form"
                className="custom-scrollbar flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4"
                onSubmit={(event) => {
                    event.preventDefault();
                    void save();
                }}
            >
                <PreviewPane row={row} category={category} previewMissingAlt={t("previewMissingAlt")} />

                <KeyValueList>
                    <KeyValue label={tMetadata("filename")} value={<bdi>{row.filename}</bdi>} title={row.filename} />
                    <KeyValue label={tMetadata("filetype")} value={row.mime === null ? null : <bdi dir="ltr">{row.mime}</bdi>} />
                    {dimensions !== null ? <KeyValue label={tMetadata("dimensions")} value={dimensions} /> : null}
                    <KeyValue
                        label={tMetadata("filesize")}
                        value={row.sizeBytes === null ? null : <bdi dir="ltr">{formatFileSize(row.sizeBytes, locale)}</bdi>}
                    />
                    <KeyValue
                        label={t("uploadedBy")}
                        value={uploaderLabel(row.uploadedByUserId, uploader, detail.isPending, locale, t("uploadedBySystem"))}
                    />
                    <KeyValue
                        label={t("uploadedAt")}
                        value={row.createdAt === null ? null : formatDate(row.createdAt, locale)}
                        title={row.createdAt === null ? undefined : formatDateTime(row.createdAt, locale)}
                    />
                </KeyValueList>
                <CopyField label={tFields("url")} value={row.url} copyLabel={t("copyUrl")} />

                <div className="flex flex-col gap-4 border-border-subtle border-t pt-4">
                    <Field label={tFields("alt")} htmlFor="media-alt" hint={tFields("altHelper")}>
                        <Input
                            ref={altRef}
                            id="media-alt"
                            dir="auto"
                            value={draft.alt}
                            onChange={set("alt")}
                            aria-describedby="media-alt-hint"
                        />
                    </Field>
                    <Field label={tFields("title")} htmlFor="media-title">
                        <Input id="media-title" dir="auto" value={draft.title} onChange={set("title")} />
                    </Field>
                    <Field label={tFields("caption")} htmlFor="media-caption">
                        <Textarea id="media-caption" dir="auto" rows={2} value={draft.caption} onChange={set("caption")} />
                    </Field>
                    <Field label={tFields("description")} htmlFor="media-description">
                        <Textarea
                            id="media-description"
                            dir="auto"
                            rows={3}
                            value={draft.description}
                            onChange={set("description")}
                        />
                    </Field>
                </div>
            </form>
            <SheetFooter className="flex-row items-center border-border border-t px-4 py-3">
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    tone="danger"
                    onClick={onDelete}
                    disabled={deleting}
                    className="me-auto"
                >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    {tFooter("delete")}
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={saving}>
                    {t("cancel")}
                </Button>
                <Button variant="primary" size="sm" type="submit" form="media-sheet-form" disabled={!dirty} isLoading={saving}>
                    {t("saveButton")}
                </Button>
            </SheetFooter>
        </>
    );
}

/**
 * «بارگذاری توسط»: «سیستم» for seeded rows, the operator's name once the single-row read lands, else
 * (an API without names, or an unknown account) the user id.
 */
function uploaderLabel(
    userId: number | null,
    uploader: { name: string | null } | null,
    loading: boolean,
    locale: Locale,
    system: string,
): string | null {
    if (userId === null) return system;
    if (uploader?.name) return uploader.name;
    return loading ? null : `#${formatNumber(userId, locale)}`;
}

interface PreviewPaneProps {
    row: AdminMedia;
    category: MediaCategory;
    previewMissingAlt: string;
}

function PreviewPane({ row, category, previewMissingAlt }: PreviewPaneProps) {
    if (category === "image") {
        return (
            <div className="flex items-center justify-center overflow-hidden rounded-lg bg-inset">
                {/* oxlint-disable-next-line nextjs/no-img-element -- external thumbnails, no Next/Image loader configured */}
                <img
                    src={mediaVariantUrl(row, "large")}
                    alt={row.alt ?? row.filename ?? previewMissingAlt}
                    className="max-h-90 w-auto max-w-full object-contain"
                />
            </div>
        );
    }
    if (category === "video") {
        return (
            <div className="flex items-center justify-center overflow-hidden rounded-lg bg-black">
                <video src={row.url} controls className="max-h-90 w-full">
                    <track kind="captions" />
                </video>
            </div>
        );
    }
    if (category === "audio") {
        return (
            <div className="flex items-center justify-center overflow-hidden rounded-lg bg-inset p-6">
                <audio src={row.url} controls className="w-full">
                    <track kind="captions" />
                </audio>
            </div>
        );
    }
    return (
        <div className="flex min-h-32 flex-col items-center justify-center gap-1 rounded-lg bg-inset text-muted-foreground">
            <bdi className="text-ui">{row.filename}</bdi>
            <bdi dir="ltr" className="text-meta">
                {row.mime ?? ""}
            </bdi>
        </div>
    );
}

function MissingState() {
    const t = useTranslations("Media.modal.missing");
    return (
        <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 p-4 text-center text-muted-foreground">
            <h3 className="font-medium text-foreground">{t("title")}</h3>
            <p className="text-ui">{t("description")}</p>
        </div>
    );
}

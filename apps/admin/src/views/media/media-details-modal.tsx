"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { CopyField } from "#/components/record/copy-field";
import { Disclosure } from "#/components/record/disclosure";
import { Field } from "#/components/record/field";
import { isSaveShortcut } from "#/components/record/record-form";
import { Badge } from "#/components/ui/badge";
import { Button, IconButton } from "#/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import { Kbd } from "#/components/ui/kbd";
import { SheetClose, SheetContent, SheetFooter, SheetRoot, SheetTitle } from "#/components/ui/sheet";
import { Skeleton } from "#/components/ui/skeleton";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import {
    ChevronEnd,
    ChevronStart,
    Copy,
    Download,
    ExternalLink,
    FileText,
    FolderTree,
    ImageIcon,
    Layers,
    type LucideIcon,
    Maximize2,
    Package,
    Palette,
    Receipt,
    Sparkles,
    Tag,
    Trash2,
    X,
} from "#/icons";
import { formatDate, formatDateTime, formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { mediaVariantUrl } from "#/lib/media-variants";
import type { AdminMedia } from "#/lib/types";
import { cn } from "#/lib/utils";

import { useMedia, useMediaReferences } from "./queries";
import { groupReferences, type MediaReferenceKind, type MediaUsage, mediaFormat, suggestedAlt } from "./references";
import { type MediaField, type MediaPatch, mediaPatch, stepForKey } from "./sheet-model";
import { classifyMediaType, formatFileSize, type MediaCategory } from "./types";

interface MediaDetailsModalProps {
    open: boolean;
    row: AdminMedia | null;
    locale: Locale;
    /** 1-based position of the row in the loaded list, and the list's total (the «۳ از ۶۰» counter). */
    position: number | null;
    total: number;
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
const KEY_IGNORE =
    'input, textarea, select, [contenteditable="true"], [role="listbox"], [role="menu"], [role="dialog"] [role="dialog"]';

/**
 * One media item as a record sheet over the library (45rem, `docs/detail-pages.md` §4.A «Media
 * item»). The sheet keeps the grid beside it and steps through the loaded items without closing.
 *
 * - **Preview.** A fixed-height stage (so stepping never makes the sheet jump) on the inset
 *   surface with a faint checkerboard for transparent files; the whole image at its own aspect
 *   ratio (`object-contain`, never cropped, never upscaled). Click (or «بزرگ‌نمایی») opens the
 *   original in a lightbox.
 * - **Facts** in one strip: dimensions, size, format (and the uploaded extension when the file was
 *   converted to WebP), who uploaded it and when. Open, download and copy the address are small
 *   actions under the preview.
 * - **Alt text** is the one field up front, with the featuring product's name offered as a one-click
 *   suggestion; title, caption, description, the file name and the full address sit under
 *   «جزئیات بیشتر».
 * - **«کاربردها»** lists every record that uses the file, each a link to where it is edited.
 * - **Saving** is one PATCH from the footer's «ذخیره» or ⌘S / Ctrl+S; nothing saves on blur.
 *   J / K, ↑ / ↓ and ← / → step through the items; Esc closes.
 */
export function MediaDetailsModal({
    open,
    row,
    locale,
    position,
    total,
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
    const rtl = useLocale() === "fa";

    useEffect(() => {
        if (!open) return;
        const handler = (event: KeyboardEvent) => {
            if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
            if (event.target instanceof HTMLElement && event.target.closest(KEY_IGNORE) !== null) return;
            const step = stepForKey(event.key, rtl);
            if (step === null) return;
            event.preventDefault();
            if (step < 0 && canPrev) onPrev();
            if (step > 0 && canNext) onNext();
        };
        /** Capture phase: the dialog popup stops keydown propagation before it reaches `window`. */
        window.addEventListener("keydown", handler, true);
        return () => window.removeEventListener("keydown", handler, true);
    }, [open, rtl, canPrev, canNext, onPrev, onNext]);

    return (
        <SheetRoot open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
            <SheetContent
                side="end"
                width="45rem"
                withCloseButton={false}
                className="overflow-hidden p-0"
                /** Land on the title (not the close button's tooltip), so ← / → / J / K step at once. */
                initialFocus={() => document.getElementById("media-sheet-title")}
            >
                <header className="flex h-12 shrink-0 items-center gap-1 border-border border-b ps-4 pe-2">
                    <SheetTitle
                        render={<span id="media-sheet-title" tabIndex={-1} />}
                        className="min-w-0 flex-1 truncate font-semibold text-body outline-none"
                        title={row === null ? undefined : row.title || row.filename}
                    >
                        {row === null ? t("title") : <bdi>{row.title || row.filename}</bdi>}
                    </SheetTitle>
                    {position !== null && total > 0 ? (
                        <span className="me-1 shrink-0 text-meta text-muted-foreground tabular-nums">
                            {t("position", { index: formatNumber(position, locale), total: formatNumber(total, locale) })}
                        </span>
                    ) : null}
                    <IconButton
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={onPrev}
                        disabled={!canPrev}
                        aria-label={t("previousHint")}
                    >
                        <ChevronStart className="size-4" aria-hidden="true" />
                    </IconButton>
                    <IconButton
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={onNext}
                        disabled={!canNext}
                        aria-label={t("nextHint")}
                    >
                        <ChevronEnd className="size-4" aria-hidden="true" />
                    </IconButton>
                    <span aria-hidden="true" className="mx-1 h-4 w-px bg-border" />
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
    const tFooter = useTranslations("Media.modal.footerLinks");
    /** The single-row read names the uploader (the list row only carries the id). */
    const detail = useMedia(row.uploadedByUserId === null ? null : row.id);
    const references = useMediaReferences(row.id);
    const [draft, setDraft] = useState<Record<MediaField, string>>(() => ({
        alt: row.alt ?? "",
        title: row.title ?? "",
        caption: row.caption ?? "",
        description: row.description ?? "",
    }));
    const [zoom, setZoom] = useState(false);
    const formRef = useRef<HTMLFormElement>(null);

    const patch = mediaPatch(row, draft);
    const dirty = Object.keys(patch).length > 0;
    const set = (field: MediaField) => (event: { target: { value: string } }) =>
        setDraft((current) => ({ ...current, [field]: event.target.value }));

    const save = async () => {
        if (!dirty || saving) return;
        try {
            await onSave(patch);
            toast.add({ title: t("savedToast"), timeout: 2000, data: { tone: "success" } });
        } catch {
            toast.add({ title: t("saveFailedToast"), timeout: 3000, data: { tone: "error" } });
        }
    };

    /** ⌘S / Ctrl+S saves from anywhere in the sheet (never the browser's save dialog). */
    const saveRef = useRef(save);
    useEffect(() => {
        saveRef.current = save;
    });
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (!isSaveShortcut(event)) return;
            event.preventDefault();
            void saveRef.current();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, []);

    const category = classifyMediaType(row.mime);
    const uploader = detail.data?.uploadedBy ?? null;
    const suggestion = references.data === undefined ? null : suggestedAlt(references.data, draft.alt);
    /** «جزئیات بیشتر» summary: the names of the filled fields (never a bare count beside the «·»). */
    const filled = (["title", "caption", "description"] as const).filter((field) => draft[field].trim().length > 0);
    const moreSummary = filled.length === 0 ? t("moreEmpty") : filled.map((field) => tFields(field)).join("، ");

    return (
        <>
            <form
                ref={formRef}
                id="media-sheet-form"
                tabIndex={-1}
                className="custom-scrollbar flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4 outline-none"
                onSubmit={(event) => {
                    event.preventDefault();
                    void save();
                }}
            >
                <div className="flex shrink-0 flex-col gap-2">
                    <PreviewStage row={row} category={category} onZoom={() => setZoom(true)} />
                    <div className="flex flex-wrap items-center gap-1">
                        {category === "image" ? (
                            <Button type="button" variant="ghost" size="xs" onClick={() => setZoom(true)}>
                                <Maximize2 aria-hidden="true" />
                                {t("zoom")}
                            </Button>
                        ) : null}
                        <Button variant="ghost" size="xs" asChild>
                            <a href={row.url} target="_blank" rel="noreferrer">
                                <ExternalLink aria-hidden="true" />
                                {t("openFile")}
                            </a>
                        </Button>
                        <Button variant="ghost" size="xs" asChild>
                            <a href={row.url} download={row.filename}>
                                <Download aria-hidden="true" />
                                {tFooter("download")}
                            </a>
                        </Button>
                        <CopyUrlButton url={row.url} label={t("copyUrl")} done={t("copyToast")} />
                    </div>
                </div>

                <FactsStrip
                    row={row}
                    locale={locale}
                    uploaderName={uploaderLabel(row, uploader, detail.isPending, locale, t("uploadedBySystem"))}
                />

                <Field
                    label={tFields("alt")}
                    htmlFor="media-alt"
                    hint={
                        suggestion === null ? (
                            tFields("altHelper")
                        ) : (
                            <span className="flex flex-wrap items-center gap-x-1">
                                {tFields("altHelper")}
                                <button
                                    type="button"
                                    className="min-w-0 max-w-full truncate text-start text-link hover:underline"
                                    title={suggestion}
                                    onClick={() => setDraft((current) => ({ ...current, alt: suggestion }))}
                                >
                                    {t("useProductName", { name: suggestion })}
                                </button>
                            </span>
                        )
                    }
                >
                    <Input id="media-alt" dir="auto" value={draft.alt} onChange={set("alt")} aria-describedby="media-alt-hint" />
                </Field>

                <UsageSection references={references} />

                <Disclosure label={t("more")} summary={moreSummary}>
                    <Field label={tFields("title")} htmlFor="media-title" hint={t("titleHint")}>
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
                    <CopyField label={tFields("url")} value={row.url} copyLabel={t("copyUrl")} />
                </Disclosure>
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
                {dirty ? <span className="hidden text-meta text-muted-foreground sm:inline">{t("unsaved")}</span> : null}
                <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={saving}>
                    {t("cancel")}
                </Button>
                <Button variant="primary" size="sm" type="submit" form="media-sheet-form" disabled={!dirty} isLoading={saving}>
                    {t("saveButton")}
                    <Kbd keys="Mod+S" size="sm" className="hidden sm:inline-flex" />
                </Button>
            </SheetFooter>
            {category === "image" ? (
                <Dialog open={zoom} onOpenChange={setZoom}>
                    <DialogContent size="xl" className="max-w-[min(90vw,80rem)] p-2" closeLabel={t("closeAria")}>
                        <DialogTitle className="sr-only">{row.title || row.filename}</DialogTitle>
                        <div className="flex max-h-[85vh] items-center justify-center overflow-auto rounded-md bg-inset">
                            {/* oxlint-disable-next-line nextjs/no-img-element -- the original object-storage file; next/image has no loader for the media bucket */}
                            <img
                                src={row.url}
                                alt={row.alt ?? ""}
                                width={row.width ?? undefined}
                                height={row.height ?? undefined}
                                className="h-auto max-h-[83vh] w-auto max-w-full object-contain"
                            />
                        </div>
                    </DialogContent>
                </Dialog>
            ) : null}
        </>
    );
}

/** «کپی نشانی»: a small text action, not a full-width field (the full address is under «جزئیات بیشتر»). */
function CopyUrlButton({ url, label, done }: { url: string; label: string; done: string }) {
    return (
        <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={async () => {
                try {
                    await navigator.clipboard.writeText(url);
                    toast.add({ title: done, timeout: 2000, data: { tone: "success" } });
                } catch {
                    /** Clipboard blocked (insecure origin): the address stays copyable under «جزئیات بیشتر». */
                }
            }}
        >
            <Copy aria-hidden="true" />
            {label}
        </Button>
    );
}

/**
 * The facts in one strip: dimensions, size, format, and who uploaded it when. Four cells on a wide
 * sheet, two per row on a phone; numbers in the locale's digits, Latin units isolated.
 */
function FactsStrip({ row, locale, uploaderName }: { row: AdminMedia; locale: Locale; uploaderName: string | null }) {
    const t = useTranslations("Media.modal");
    const tMetadata = useTranslations("Media.modal.metadata");
    const { format, convertedFrom } = mediaFormat(row.mime, row.filename);
    /** LRI…PDI keeps "width × height" in reading order inside RTL text. */
    const dimensions =
        row.width !== null && row.height !== null
            ? `⁦${formatNumber(row.width, locale)} × ${formatNumber(row.height, locale)}⁩`
            : null;
    const cells: Array<{ label: string; value: ReactNode; title?: string; wrap?: boolean }> = [
        { label: tMetadata("dimensions"), value: dimensions ?? "—" },
        {
            label: tMetadata("filesize"),
            value: row.sizeBytes === null ? "—" : <bdi dir="ltr">{formatFileSize(row.sizeBytes, locale)}</bdi>,
        },
        {
            label: tMetadata("filetype"),
            value: (
                <>
                    <bdi dir="ltr">{format ?? "—"}</bdi>
                    {convertedFrom !== null ? (
                        <span className="text-faint"> {t("convertedFrom", { ext: convertedFrom })}</span>
                    ) : null}
                </>
            ),
            title:
                convertedFrom !== null
                    ? t("convertedHint", { ext: convertedFrom, format: format ?? "" })
                    : (row.mime ?? undefined),
        },
        {
            label: t("uploaded"),
            value: (
                <>
                    {uploaderName ?? <Skeleton className="inline-block h-3 w-16 align-middle" />}
                    {row.createdAt !== null ? (
                        <span className="block text-meta text-muted-foreground">{formatDate(row.createdAt, locale)}</span>
                    ) : null}
                </>
            ),
            title: row.createdAt === null ? undefined : formatDateTime(row.createdAt, locale),
            wrap: true,
        },
    ];
    return (
        <dl className="grid shrink-0 grid-cols-2 gap-y-3 rounded-lg border border-border-subtle py-2.5 sm:grid-cols-4 sm:divide-x sm:divide-border-subtle sm:rtl:divide-x-reverse">
            {cells.map((cell) => (
                <div key={cell.label} className="flex min-w-0 flex-col gap-0.5 px-3" title={cell.title}>
                    <dt className="text-meta text-muted-foreground">{cell.label}</dt>
                    <dd className={cn("text-ui text-foreground tabular-nums", cell.wrap === true ? "break-words" : "truncate")}>
                        {cell.value}
                    </dd>
                </div>
            ))}
        </dl>
    );
}

const KIND_ICONS: Record<MediaReferenceKind, LucideIcon> = {
    product: Package,
    category: FolderTree,
    brand: Tag,
    collection: Layers,
    banner: ImageIcon,
    page: FileText,
    design: Palette,
    branding: Sparkles,
    order: Receipt,
};

/** «کاربردها»: one row per record that uses the file, linking to where it is edited. */
function UsageSection({ references }: { references: ReturnType<typeof useMediaReferences> }) {
    const t = useTranslations("Media.usage");
    const locale = useLocale() as Locale;
    const usages = references.data === undefined ? null : groupReferences(references.data);
    return (
        <section aria-labelledby="media-usage-title" className="flex shrink-0 flex-col gap-2">
            <h3 id="media-usage-title" className="flex items-center gap-2 font-medium text-foreground text-ui">
                {t("title")}
                <span className="text-meta text-muted-foreground tabular-nums">
                    {usages === null || usages.length === 0 ? "" : formatNumber(usages.length, locale)}
                </span>
            </h3>
            {references.isError ? (
                <p className="flex items-center gap-2 text-meta text-muted-foreground">
                    {t("error")}
                    <button type="button" className="text-link hover:underline" onClick={() => void references.refetch()}>
                        {t("retry")}
                    </button>
                </p>
            ) : usages === null ? (
                <div className="flex flex-col gap-1.5" aria-busy="true">
                    <Skeleton className="h-11 rounded-md" />
                    <Skeleton className="h-11 rounded-md" />
                </div>
            ) : usages.length === 0 ? (
                <div className="rounded-md bg-inset px-3 py-2.5">
                    <p className="text-ui text-foreground">{t("empty")}</p>
                    <p className="text-meta text-muted-foreground">{t("emptyHint")}</p>
                </div>
            ) : (
                <ul className="flex flex-col divide-y divide-border-subtle rounded-md border border-border-subtle">
                    {usages.map((usage) => (
                        <li key={usage.key}>
                            <UsageRow usage={usage} />
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}

function UsageRow({ usage }: { usage: MediaUsage }) {
    const t = useTranslations("Media.usage");
    const Icon = KIND_ICONS[usage.kind];
    const name = usage.label ?? t(`fallback.${usage.kind}`);
    /** A banner's placement key reads as its name («اسلایدر صفحهٔ اصلی»); other details are codes. */
    const placementKey = `placement.${usage.detail ?? ""}`;
    const detailText = usage.kind === "banner" && t.has(placementKey as never) ? t(placementKey as never) : usage.detail;
    return (
        <Link
            href={usage.href as never}
            className="group flex min-h-11 items-center gap-3 px-3 py-1.5 outline-none transition-colors duration-150 hover:bg-accent hover:duration-0 focus-visible:bg-accent motion-reduce:transition-none"
        >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-inset text-muted-foreground">
                <Icon className="size-3.5" aria-hidden="true" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-ui text-foreground" title={name}>
                    <bdi>{usage.kind === "order" && usage.label !== null ? t("orderNumber", { number: usage.label }) : name}</bdi>
                </span>
                <span className="truncate text-meta text-muted-foreground">
                    {t(`kind.${usage.kind}`)}
                    {usage.detail !== null && usage.kind !== "order" ? (
                        <>
                            {" · "}
                            <bdi dir={usage.kind === "page" ? "auto" : "ltr"}>{detailText}</bdi>
                        </>
                    ) : null}
                </span>
            </span>
            <span className="flex shrink-0 flex-wrap justify-end gap-1">
                {usage.trashed ? (
                    <Badge variant="outline" tone="warning">
                        {t("trashed")}
                    </Badge>
                ) : null}
                {usage.roles.map((role) => (
                    <Badge key={role} variant="secondary">
                        {t(`role.${role}`)}
                    </Badge>
                ))}
            </span>
            <ChevronEnd className="size-4 shrink-0 text-faint group-hover:text-muted-foreground" aria-hidden="true" />
        </Link>
    );
}

/**
 * «بارگذاری توسط»: «سیستم» for seeded rows, the operator's name once the single-row read lands, else
 * (an API without names, or an unknown account) the user id; `null` while the name loads.
 */
function uploaderLabel(
    row: AdminMedia,
    uploader: { name: string | null } | null,
    loading: boolean,
    locale: Locale,
    system: string,
): string | null {
    if (row.uploadedByUserId === null) return system;
    if (uploader?.name) return uploader.name;
    return loading ? null : `#${formatNumber(row.uploadedByUserId, locale)}`;
}

interface PreviewStageProps {
    row: AdminMedia;
    category: MediaCategory;
    onZoom: () => void;
}

/**
 * The preview stage. Its height is fixed (`min(22rem, 42vh)`), so stepping between a landscape
 * banner and a portrait photo never resizes the sheet; the file sits inside at its own aspect ratio
 * (`object-contain`, no crop, never upscaled past its pixels). `shrink-0` keeps the stage from
 * collapsing inside the scrolling form, which is what cropped the old preview to a strip.
 */
function PreviewStage({ row, category, onZoom }: PreviewStageProps) {
    const t = useTranslations("Media.modal");
    const stage = "relative flex h-[min(22rem,42vh)] shrink-0 items-center justify-center overflow-hidden rounded-lg bg-inset";
    if (category === "image") {
        return (
            <button
                type="button"
                onClick={onZoom}
                aria-label={t("zoom")}
                className={cn(
                    stage,
                    "cursor-zoom-in p-3 outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid",
                    "[background-image:repeating-conic-gradient(var(--color-border-subtle)_0_25%,transparent_0_50%)] [background-size:16px_16px]",
                )}
            >
                {/* oxlint-disable-next-line nextjs/no-img-element -- object-storage variant; next/image has no loader for the media bucket */}
                <img
                    src={mediaVariantUrl(row, "large")}
                    alt={row.alt ?? ""}
                    width={row.width ?? undefined}
                    height={row.height ?? undefined}
                    className="h-auto max-h-full w-auto max-w-full object-contain"
                />
            </button>
        );
    }
    if (category === "video") {
        return (
            <div className={cn(stage, "bg-black")}>
                <video src={row.url} controls className="max-h-full max-w-full">
                    <track kind="captions" />
                </video>
            </div>
        );
    }
    if (category === "audio") {
        return (
            <div className={cn(stage, "h-32 p-6")}>
                <audio src={row.url} controls className="w-full">
                    <track kind="captions" />
                </audio>
            </div>
        );
    }
    return (
        <div className={cn(stage, "h-32 flex-col gap-1 text-muted-foreground")}>
            <FileText className="size-6" aria-hidden="true" />
            <bdi className="text-ui">{row.filename}</bdi>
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

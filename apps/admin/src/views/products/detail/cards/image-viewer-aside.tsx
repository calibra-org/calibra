"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { useUpdateMedia } from "#/components/media-library/queries";
import { mediaFormat } from "#/components/media-library/references";
import { formatFileSize } from "#/components/media-library/types";
import { Button, Anchor } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Skeleton } from "#/components/ui/skeleton";
import { toast } from "#/components/ui/toast";
import { AlertTriangle, Download, ExternalLink, Info, RefreshCw, Star, X } from "#/icons";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import type { AdminMedia } from "#/lib/types";
import { cn } from "#/lib/utils";
import { mediaSheet } from "#/views/media/media-sheet-definition";

import { type ImageIssue, imageIssues, LOW_RES_EDGE } from "./images-model";

export interface ImageViewerAsideProps {
    mediaId: number;
    index: number;
    total: number;
    /** The library row; `undefined` while it loads. */
    media: AdminMedia | undefined;
    originalUrl: string;
    productName: string;
    versionNames: readonly string[];
    autoFocusAlt: boolean;
    onMakeCover: () => void;
    onReplace: () => void;
    onRemove: () => void;
}

/**
 * The viewer's details column for a product photo: its facts, the soft warnings, the alt text
 * (saved straight to the library item, which every place that shows the photo reads), the
 * versions that show it, and the actions (cover, replace, download, open in the library, remove).
 */
export function ImageViewerAside({
    mediaId,
    index,
    total,
    media,
    originalUrl,
    productName,
    versionNames,
    autoFocusAlt,
    onMakeCover,
    onReplace,
    onRemove,
}: ImageViewerAsideProps) {
    const t = useTranslations("Products.record.images");
    const locale = useLocale() as Locale;
    const isCover = index === 0;
    const issues = media === undefined ? [] : imageIssues(media);

    return (
        <div className="flex flex-col gap-5 p-4">
            <section aria-labelledby="viewer-facts" className="flex flex-col gap-2">
                <h3 id="viewer-facts" className="font-medium text-foreground text-ui">
                    {t("aside.facts")}
                </h3>
                <Facts media={media} locale={locale} />
            </section>

            {issues.length > 0 && media !== undefined ? (
                <ul className="flex flex-col gap-1.5">
                    {issues.map((issue) => (
                        <IssueRow key={issue} issue={issue} media={media} locale={locale} />
                    ))}
                </ul>
            ) : null}

            {media === undefined ? (
                <Skeleton className="h-16 rounded-md" />
            ) : (
                <AltField key={mediaId} media={media} productName={productName} focusOnMount={autoFocusAlt} />
            )}

            {versionNames.length > 0 ? (
                <section aria-labelledby="viewer-versions" className="flex flex-col gap-1.5">
                    <h3 id="viewer-versions" className="font-medium text-foreground text-ui">
                        {t("versionsTitle")}
                    </h3>
                    <ul className="flex flex-wrap gap-1">
                        {versionNames.map((name) => (
                            <li key={name} className="rounded-md bg-muted px-2 py-0.5 text-meta text-muted-foreground">
                                <bdi>{name}</bdi>
                            </li>
                        ))}
                    </ul>
                </section>
            ) : null}

            <section aria-labelledby="viewer-actions" className="flex flex-col gap-0.5 border-border-subtle border-t pt-3">
                <h3 id="viewer-actions" className="sr-only">
                    {t("aside.actions")}
                </h3>
                <ActionButton
                    onClick={onMakeCover}
                    disabledReason={isCover ? t("alreadyCover") : undefined}
                    icon={<Star aria-hidden="true" />}
                >
                    {isCover ? t("cover") : t("menu.makeCover")}
                </ActionButton>
                <ActionButton onClick={onReplace} icon={<RefreshCw aria-hidden="true" />}>
                    {t("menu.replace")}
                </ActionButton>
                <Button
                    variant="ghost"
                    size="sm"
                    className="justify-start"
                    render={<Anchor href={originalUrl} download={media?.filename ?? true} target="_blank" rel="noreferrer" />}
                >
                    <Download aria-hidden="true" />
                    {t("aside.download")}
                </Button>
                <Button
                    variant="ghost"
                    size="sm"
                    className="justify-start"
                    render={
                        <Link
                            href={
                                routes.media.library.generate(undefined, { sheets: [mediaSheet.entry({ id: mediaId })] }) as never
                            }
                            target="_blank"
                            rel="noreferrer"
                        />
                    }
                >
                    <ExternalLink aria-hidden="true" />
                    {t("aside.openInLibrary")}
                </Button>
                <Button type="button" variant="ghost" size="sm" tone="danger" className="justify-start" onClick={onRemove}>
                    <X aria-hidden="true" />
                    {t("menu.remove")}
                </Button>
                <p className="ps-2 text-meta text-muted-foreground">{t("aside.removeHint")}</p>
                <p className="sr-only">{t("tileLabel", { index: index + 1, total })}</p>
            </section>
        </div>
    );
}

function ActionButton({
    onClick,
    disabledReason,
    icon,
    children,
}: {
    onClick: () => void;
    disabledReason?: string;
    icon: ReactNode;
    children: ReactNode;
}) {
    return (
        <Button
            type="button"
            variant="ghost"
            size="sm"
            className="justify-start"
            onClick={onClick}
            disabledReason={disabledReason}
        >
            {icon}
            {children}
        </Button>
    );
}

/** Dimensions, size, format and file name; numbers in the locale's digits, Latin units isolated. */
function Facts({ media, locale }: { media: AdminMedia | undefined; locale: Locale }) {
    const t = useTranslations("Products.record.images.aside");
    if (media === undefined) {
        return (
            <div className="flex flex-col gap-1.5" aria-busy="true">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-4 w-2/3" />
            </div>
        );
    }
    const { format } = mediaFormat(media.mime, media.filename);
    const rows: Array<{ label: string; value: ReactNode }> = [
        { label: t("dimensions"), value: dimensionsOf(media, locale) ?? "—" },
        { label: t("size"), value: <bdi dir="ltr">{formatFileSize(media.sizeBytes, locale)}</bdi> },
        { label: t("format"), value: <bdi dir="ltr">{format ?? "—"}</bdi> },
        {
            label: t("filename"),
            value: (
                <bdi dir="ltr" className="break-all">
                    {media.filename}
                </bdi>
            ),
        },
    ];
    return (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-ui">
            {rows.map((row) => (
                <div key={row.label} className="contents">
                    <dt className="text-muted-foreground">{row.label}</dt>
                    <dd className="min-w-0 text-foreground tabular-nums">{row.value}</dd>
                </div>
            ))}
        </dl>
    );
}

/** "width × height", kept in reading order inside RTL text (LRI … PDI). */
function dimensionsOf(media: Pick<AdminMedia, "width" | "height">, locale: Locale): string | null {
    if (media.width === null || media.height === null) return null;
    return `⁦${formatNumber(media.width, locale)} × ${formatNumber(media.height, locale)}⁩`;
}

function IssueRow({ issue, media, locale }: { issue: ImageIssue; media: AdminMedia; locale: Locale }) {
    const t = useTranslations("Products.record.images.issueHint");
    const size = dimensionsOf(media, locale) ?? "";
    const warning = issue !== "notSquare";
    const Icon = warning ? AlertTriangle : Info;
    return (
        <li
            className={cn(
                "flex items-start gap-2 rounded-md px-2.5 py-2 text-meta",
                warning ? "bg-warning-subtle text-foreground" : "bg-inset text-muted-foreground",
            )}
        >
            <Icon className={cn("mt-0.5 size-3.5 shrink-0", warning ? "text-warning" : "text-faint")} aria-hidden="true" />
            <span>{t(issue, { size, min: formatNumber(LOW_RES_EDGE, locale) })}</span>
        </li>
    );
}

/**
 * The alt text, edited in place and saved on «ذخیرهٔ متن» or Enter (one PATCH to the library item).
 * The product's name is a one-click starting point.
 */
function AltField({ media, productName, focusOnMount }: { media: AdminMedia; productName: string; focusOnMount: boolean }) {
    const t = useTranslations("Products.record.images.aside");
    const reasons = useTranslations("Common.reasons");
    const update = useUpdateMedia();
    const [value, setValue] = useState(media.alt ?? "");
    const saved = (media.alt ?? "").trim();
    const dirty = value.trim() !== saved;
    const suggestion = productName.trim();
    const inputRef = useRef<HTMLInputElement>(null);
    /** «ویرایش متن جایگزین» opens the viewer to type at once (after the dialog has placed its own focus). */
    useEffect(() => {
        if (!focusOnMount) return;
        const id = window.setTimeout(() => inputRef.current?.focus(), 60);
        return () => window.clearTimeout(id);
    }, [focusOnMount]);

    const save = async () => {
        if (!dirty || update.isPending) return;
        const next = value.trim();
        try {
            await update.mutateAsync({ id: media.id, alt: next.length === 0 ? null : next });
            toast.add({ title: t("altSaved"), timeout: 2000, data: { tone: "success" } });
        } catch {
            toast.add({ title: t("altFailed"), timeout: 3000, data: { tone: "error" } });
        }
    };

    return (
        <form
            className="flex flex-col gap-1.5"
            onSubmit={(event) => {
                event.preventDefault();
                event.stopPropagation();
                void save();
            }}
        >
            <label htmlFor="viewer-alt" className="font-medium text-foreground text-ui">
                {t("alt")}
            </label>
            <div className="flex gap-1.5">
                <Input
                    id="viewer-alt"
                    dir="auto"
                    value={value}
                    placeholder={t("altPlaceholder")}
                    onChange={(event) => setValue(event.target.value)}
                    ref={inputRef}
                    aria-describedby="viewer-alt-hint"
                    className="min-w-0 flex-1"
                />
                <Button
                    type="submit"
                    size="sm"
                    disabledReason={dirty ? undefined : reasons("nothingChanged")}
                    isLoading={update.isPending}
                    className="h-8 shrink-0"
                >
                    {t("altSave")}
                </Button>
            </div>
            <p id="viewer-alt-hint" className="text-meta text-muted-foreground">
                {t("altHint")}
            </p>
            {value.trim().length === 0 && suggestion.length > 0 ? (
                <button
                    type="button"
                    className="self-start text-meta text-link hover:underline"
                    onClick={() => setValue(suggestion)}
                    title={suggestion}
                >
                    {t("useProductName")}
                </button>
            ) : null}
        </form>
    );
}

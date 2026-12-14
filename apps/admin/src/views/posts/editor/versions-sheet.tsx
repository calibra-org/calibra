"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { displayLocalized, useEditingLocale } from "#/components/localized";
import { StatusBadge } from "#/components/StatusBadge";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Skeleton } from "#/components/ui/skeleton";
import { ArrowStart, History, RotateCcw } from "#/icons";
import { formatDateTime, formatNumber, formatRelativeTime } from "#/lib/format";
import { wordDelta } from "#/lib/posts/version-diff";
import { proxyErrorStatus } from "#/lib/queries/api-client";
import {
    type AdminPostBlockDiff,
    type AdminPostVersionSummary,
    usePostVersion,
    usePostVersions,
    usePreviousPostVersion,
} from "#/lib/queries/posts";
import { SheetFrame, SheetLoading, SheetNotFound, useSheetLayer, useSheetNavigation, useSheetViewState } from "#/lib/sheets";
import { cn } from "#/lib/utils";

import { VersionDiff } from "./version-diff";
import { postVersionsSheet } from "./versions-sheet-definition";

export interface PostVersionsSheetProps {
    postId: number;
    /** `posts.publish`: restoring publishes, so only an admin sees «بازگردانی این نسخه». */
    canRestore: boolean;
    /** Flushes autosave, restores the version and reloads the editor; `true` once it is live. */
    onRestore: (versionId: number) => Promise<boolean>;
}

/**
 * Content of `?sheets=posts.versions~…` (blog spec §5.3): the timeline of published versions, and
 * one version's block diff with its restore action.
 */
export function PostVersionsSheet(props: PostVersionsSheetProps): ReactNode {
    const params = postVersionsSheet.useParams();
    if (params === null) return <SheetNotFound />;
    if (params.versionId === null) return <VersionTimeline postId={props.postId} />;
    return <VersionDetail {...props} versionId={params.versionId} />;
}

function sourceTone(source: AdminPostVersionSummary["source"]): "info" | "neutral" | "warning" {
    if (source === "restore") return "warning";
    if (source === "schedule") return "info";
    return "neutral";
}

/** The timeline layer: every version, newest first, a page at a time. */
function VersionTimeline({ postId }: { postId: number }) {
    const t = useTranslations("PostEditor.versions");
    const query = usePostVersions(postId);
    const open = postVersionsSheet.useOpen();

    if (query.isError && proxyErrorStatus(query.error) === 404) return <SheetNotFound />;
    return (
        <SheetFrame title={t("title")} description={t("description")} bodyClassName="flex flex-col gap-3">
            {query.isPending ? (
                <div className="flex flex-col gap-2" aria-busy="true">
                    {[0, 1, 2].map((key) => (
                        <Skeleton key={key} className="h-16 w-full" />
                    ))}
                </div>
            ) : query.isError ? (
                <div className="flex flex-col items-center gap-3 py-10 text-center">
                    <span className="text-muted-foreground text-ui">{t("loadError")}</span>
                    <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
                        {t("retry")}
                    </Button>
                </div>
            ) : query.items.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-12 text-center" data-testid="post-versions-empty">
                    <History className="size-6 text-muted-foreground" aria-hidden="true" />
                    <p className="text-muted-foreground text-ui">{t("empty")}</p>
                </div>
            ) : (
                <ol className="flex flex-col divide-y divide-border-subtle rounded-md border border-border">
                    {query.items.map((version, index) => (
                        <li key={version.id}>
                            <VersionRow
                                version={version}
                                previousWords={query.items[index + 1]?.word_count ?? (version.number === 1 ? null : undefined)}
                                onOpen={() => open({ versionId: version.id })}
                            />
                        </li>
                    ))}
                </ol>
            )}
            {query.hasNextPage ? (
                <Button
                    variant="outline"
                    size="sm"
                    className="self-center"
                    isLoading={query.isFetchingNextPage}
                    onClick={() => void query.fetchNextPage()}
                >
                    {t("more")}
                </Button>
            ) : null}
        </SheetFrame>
    );
}

/** One timeline row: number, source, who and when, the note and the word delta; opens the diff. */
function VersionRow({
    version,
    previousWords,
    onOpen,
}: {
    version: AdminPostVersionSummary;
    /** The words of the version before (`null`: this is the first; `undefined`: not loaded yet). */
    previousWords: number | null | undefined;
    onOpen: () => void;
}) {
    const t = useTranslations("PostEditor.versions");
    const locale = useLocale() as Locale;
    const { mainLocale } = useEditingLocale();
    const delta = previousWords === undefined ? undefined : wordDelta(version.word_count, previousWords);
    return (
        <button
            type="button"
            onClick={onOpen}
            className="flex w-full flex-col gap-1 px-3 py-2.5 text-start hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            data-testid="post-version-row"
        >
            <span className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="font-medium text-ui">{t("number", { number: formatNumber(version.number, locale) })}</span>
                {version.is_current ? <StatusBadge tone="success">{t("current")}</StatusBadge> : null}
                <StatusBadge tone={sourceTone(version.source)} dot={false}>
                    {t(`source.${version.source}`)}
                </StatusBadge>
                <span className="ms-auto text-muted-foreground text-meta" title={formatDateTime(version.published_at, locale)}>
                    {formatRelativeTime(version.published_at, locale)}
                </span>
            </span>
            <span className="truncate text-muted-foreground text-meta">
                <bdi>{displayLocalized(version.title, mainLocale, mainLocale)}</bdi>
            </span>
            <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-muted-foreground text-meta">
                <span>{version.published_by?.name ?? t("unknownPublisher")}</span>
                <span className="tabular-nums">
                    {t("words", { count: formatNumber(version.word_count, locale) })}
                    {delta === undefined || delta === null || delta === 0 ? null : (
                        <span className={cn("ms-1", delta > 0 ? "text-success" : "text-danger")} dir="ltr">
                            {delta > 0 ? "+" : "−"}
                            {formatNumber(Math.abs(delta), locale)}
                        </span>
                    )}
                </span>
            </span>
            {version.note ? (
                <span className="line-clamp-2 text-meta">
                    <bdi>{version.note}</bdi>
                </span>
            ) : null}
        </button>
    );
}

type CompareMode = "previous" | "draft";

/** One version: what it changed (against the version before) or how the draft differs from it, and restore. */
function VersionDetail({ postId, versionId, canRestore, onRestore }: PostVersionsSheetProps & { versionId: number }) {
    const t = useTranslations("PostEditor.versions");
    const locale = useLocale() as Locale;
    const layer = useSheetLayer();
    const navigation = useSheetNavigation();
    const open = postVersionsSheet.useOpen();
    const [mode, setMode] = useSheetViewState<CompareMode>("compare", "previous");
    const [confirming, setConfirming] = useState(false);
    const selected = usePostVersion(postId, versionId, "draft");
    const version = selected.data;
    const number = version?.number ?? null;
    const previous = usePreviousPostVersion(postId, number);
    const previousId = previous.data?.id ?? null;
    const previousDiff = usePostVersion(mode === "previous" ? postId : null, previousId, versionId);

    if (selected.isError && proxyErrorStatus(selected.error) === 404) return <SheetNotFound />;
    if (version === undefined) {
        if (selected.isError) {
            return (
                <SheetFrame title={t("title")}>
                    <div className="flex flex-col items-center gap-3 py-10 text-center">
                        <span className="text-muted-foreground text-ui">{t("loadError")}</span>
                        <Button variant="outline" size="sm" onClick={() => void selected.refetch()}>
                            {t("retry")}
                        </Button>
                    </div>
                </SheetFrame>
            );
        }
        return <SheetLoading />;
    }
    /** The steps to draw: the first version's blocks are all new; otherwise the API's diff. */
    const steps: AdminPostBlockDiff[] | undefined = (() => {
        if (mode === "draft") return version.compare.diff;
        if (version.number === 1) {
            return version.document.content.map((block, afterIndex): AdminPostBlockDiff => ({
                kind: "added",
                after: block,
                afterIndex,
            }));
        }
        return previousDiff.data?.compare.diff;
    })();
    const loadingDiff = steps === undefined && !previous.isError && !previousDiff.isError;

    const footer = (
        <div className="flex w-full items-center gap-2">
            {layer !== null && layer.depth === 0 ? (
                <Button variant="ghost" size="sm" onClick={() => open({ versionId: null }, { mode: "replace" })}>
                    <ArrowStart aria-hidden="true" />
                    {t("all")}
                </Button>
            ) : null}
            {canRestore && !version.is_current ? (
                <Button
                    variant="primary"
                    size="sm"
                    className="ms-auto"
                    onClick={() => setConfirming(true)}
                    data-testid="post-version-restore"
                >
                    <RotateCcw aria-hidden="true" />
                    {t("restore")}
                </Button>
            ) : null}
        </div>
    );

    return (
        <SheetFrame
            title={t("number", { number: formatNumber(version.number, locale) })}
            description={
                <span className="flex flex-wrap items-center gap-x-2">
                    <span>{t(`source.${version.source}`)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{version.published_by?.name ?? t("unknownPublisher")}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDateTime(version.published_at, locale)}</span>
                </span>
            }
            footer={canRestore || (layer !== null && layer.depth === 0) ? footer : undefined}
            bodyClassName="flex flex-col gap-4"
        >
            {version.note ? (
                <p className="rounded-md bg-inset px-3 py-2 text-ui">
                    <bdi>{version.note}</bdi>
                </p>
            ) : null}
            {version.is_current ? <p className="text-muted-foreground text-meta">{t("isCurrent")}</p> : null}
            <SegmentedControl
                aria-label={t("compareLabel")}
                value={mode}
                onValueChange={(value) => setMode(value as CompareMode)}
                className="w-full"
            >
                <SegmentedControlItem value="previous" className="flex-1" data-testid="post-version-compare-previous">
                    {t("comparePrevious")}
                </SegmentedControlItem>
                <SegmentedControlItem value="draft" className="flex-1" data-testid="post-version-compare-draft">
                    {t("compareDraft")}
                </SegmentedControlItem>
            </SegmentedControl>
            <p className="text-muted-foreground text-meta">
                {mode === "previous"
                    ? version.number === 1
                        ? t("firstVersionHint")
                        : t("comparePreviousHint")
                    : t("compareDraftHint")}
            </p>
            {loadingDiff ? (
                <div className="flex flex-col gap-2" aria-busy="true">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-full" />
                </div>
            ) : steps === undefined ? (
                <p className="text-muted-foreground text-ui">{t("loadError")}</p>
            ) : (
                <VersionDiff steps={steps} />
            )}
            <ConfirmDialog
                open={confirming}
                onOpenChange={setConfirming}
                title={t("restoreTitle", { number: formatNumber(version.number, locale) })}
                description={t("restoreBody")}
                confirmLabel={t("restoreConfirm")}
                cancelLabel={t("cancel")}
                tone="warning"
                onConfirm={async () => {
                    if (await onRestore(version.id)) navigation.clear();
                    else throw new Error("restore failed");
                }}
            />
        </SheetFrame>
    );
}

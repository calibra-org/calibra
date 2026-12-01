"use client";

import type { DesignDocument } from "@calibra/composer";
import { ChevronDown, Eye, History, RotateCcw } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";

import { useAnnounce } from "../a11y/announcer";
import { useEditorUi } from "../panels/editor-ui";
import { type ChangeSummary, summarizeChanges } from "../publish-ui/changes";
import { SummaryList } from "../publish-ui/publish-dialog";
import { useEditor, useEditorStore } from "../state/context";
import { Button, cn, Sheet, Skeleton, useToast } from "../ui";

/**
 * Versions: every publish, newest first (number, who, when, its note, the live one marked), each
 * with "what changed" (the same summary the publish dialog shows, against the version before it)
 * and a read-only preview of the real page. "Restore" is one click plus a confirming second click on
 * the same button, which warns when unpublished draft changes would be replaced; it publishes a copy
 * of that version as a NEW version and resets the draft to it, so restoring is itself reversible.
 */
interface Version {
    id: number;
    number: number;
    source: "publish" | "restore" | "schedule";
    restored_from_id: number | null;
    note: string | null;
    published_by: { id: number; name: string } | null;
    published_at: string;
    is_current: boolean;
}

const PAGE_SIZE = 20;

/** "3 minutes ago" in the editor's language, from the API's ISO instant. */
export function relativeTime(iso: string, locale: string, now = Date.now()): string {
    const seconds = Math.round((Date.parse(iso) - now) / 1000);
    const format = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    const abs = Math.abs(seconds);
    if (abs < 45) return format.format(0, "second");
    if (abs < 3600) return format.format(Math.round(seconds / 60), "minute");
    if (abs < 86_400) return format.format(Math.round(seconds / 3600), "hour");
    if (abs < 86_400 * 30) return format.format(Math.round(seconds / 86_400), "day");
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(iso));
}

/**
 * Versions are scoped to what is open: the design's on a fixed page, the content page's own on a
 * merchant page (`pages/{id}/versions`; a page version holds its body only).
 */
export function VersionsSheet() {
    const t = useTranslations("composer.editor.versions");
    const ui = useEditorUi();
    const pageId = useEditor((s) => s.pageTarget?.id ?? null);
    return (
        <Sheet open={ui.versionsOpen} onOpenChange={ui.setVersionsOpen} title={t("title")} side="end" scrollArea>
            <p className="pb-3 text-body-sm leading-6 text-muted-foreground">
                {pageId === null ? t("description") : t("pageDescription")}
            </p>
            {ui.versionsOpen ? <VersionList key={pageId ?? "design"} target={pageId} /> : null}
        </Sheet>
    );
}

/** The versions route prefix of a target: the design's, or a content page's. */
const versionsOf = (pageId: number | null) => (pageId === null ? "versions" : `pages/${pageId}/versions`);

function VersionList({ target }: { target: number | null }) {
    const t = useTranslations("composer.editor.versions");
    const locale = useLocale();
    const store = useEditorStore();
    const announce = useAnnounce();
    const toast = useToast();
    const writable = useEditor((s) => s.lock.held && !s.lock.lost);
    const dirty = useEditor((s) => s.hasUnpublished || s.saveState !== "saved");
    const ui = useEditorUi();
    const published = useEditor((s) => s.publishedVersion?.id ?? null);
    const [versions, setVersions] = useState<Version[] | null>(null);
    const [page, setPage] = useState(1);
    const [more, setMore] = useState(false);
    const [confirming, setConfirming] = useState<number | null>(null);
    const [restoring, setRestoring] = useState<number | null>(null);

    const load = useCallback(
        (at: number) =>
            store.api.request<Version[]>("GET", `${versionsOf(target)}?page=${at}&limit=${PAGE_SIZE}`).then((res) => {
                if (!res.ok) {
                    setVersions((current) => current ?? []);
                    return;
                }
                setVersions((current) => (at === 1 ? res.data : [...(current ?? []), ...res.data]));
                setMore(res.data.length === PAGE_SIZE);
                setPage(at);
            }),
        [store, target],
    );

    /** The list reloads whenever the live version changes (a publish or a restore). */
    useEffect(() => {
        void load(1);
    }, [load, published]);

    const restore = async (version: Version) => {
        if (confirming !== version.id) {
            setConfirming(version.id);
            return;
        }
        setConfirming(null);
        setRestoring(version.id);
        const ok = await store.restore(version.id);
        setRestoring(null);
        if (!ok) {
            toast({ tone: "error", title: t("failed") });
            return;
        }
        const number = store.getState().publishedVersion?.number ?? 0;
        announce(t("restored", { number }));
        toast({ tone: "success", title: t("restored", { number }) });
        void load(1);
    };

    if (versions === null) {
        return (
            <div className="flex flex-col gap-3 p-1">
                {[0, 1, 2].map((n) => (
                    <Skeleton key={n} className="h-16 rounded-tile" />
                ))}
            </div>
        );
    }
    if (versions.length === 0) {
        return (
            <div className="flex flex-col items-center gap-2 py-10 text-center text-body-sm text-muted-foreground">
                <History aria-hidden="true" className="size-8" />
                {t("empty")}
            </div>
        );
    }
    const numberOf = (id: number | null) => versions.find((version) => version.id === id)?.number;

    return (
        <ol className="flex flex-col gap-2 pb-4" data-testid="composer-versions">
            {versions.map((version) => (
                <li
                    key={version.id}
                    className={cn(
                        "flex items-start gap-3 rounded-tile border p-3",
                        version.is_current ? "border-accent bg-accent-soft/40" : "border-divider",
                    )}
                    data-testid="composer-version"
                >
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-body-sm font-bold tabular-nums">
                        {new Intl.NumberFormat(locale).format(version.number)}
                    </span>
                    <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-x-2 text-body-sm font-bold">
                            {t("number", { number: version.number })}
                            {version.is_current ? (
                                <span className="rounded-pill bg-accent px-2 text-caption font-medium text-accent-foreground">
                                    {t("current")}
                                </span>
                            ) : null}
                        </p>
                        <p className="text-caption text-muted-foreground">
                            {version.published_by?.name ?? t("unknownPublisher")} · {relativeTime(version.published_at, locale)}
                        </p>
                        {version.source === "restore" && version.restored_from_id !== null ? (
                            <p className="text-caption text-muted-foreground">
                                {t("restoredFrom", { number: numberOf(version.restored_from_id) ?? "…" })}
                            </p>
                        ) : null}
                        {version.note ? <p className="mt-1 text-body-sm break-words">{version.note}</p> : null}
                        {target === null ? (
                            <VersionChanges version={version} previous={versions[versions.indexOf(version) + 1] ?? null} />
                        ) : null}
                        {confirming === version.id && dirty ? (
                            <p role="alert" className="mt-1.5 text-caption text-warning-ink">
                                {t("discardsDraft")}
                            </p>
                        ) : null}
                        <button
                            type="button"
                            onClick={() => {
                                ui.setPreviewVersion({ id: version.id, number: version.number, current: version.is_current });
                                ui.setVersionsOpen(false);
                            }}
                            className="mt-1.5 inline-flex items-center gap-1 rounded-control text-caption font-medium text-accent-ink hover:underline"
                            data-testid="composer-version-preview"
                        >
                            <Eye aria-hidden="true" className="size-3.5" />
                            {t("preview")}
                        </button>
                    </div>
                    {!version.is_current && writable ? (
                        <Button
                            size="sm"
                            variant={confirming === version.id ? "primary" : "outline"}
                            loading={restoring === version.id}
                            iconStart={<RotateCcw aria-hidden="true" className="size-3.5" />}
                            onClick={() => void restore(version)}
                            onBlur={() => setConfirming((current) => (current === version.id ? null : current))}
                            data-testid="composer-version-restore"
                        >
                            {restoring === version.id
                                ? t("restoring")
                                : confirming === version.id
                                  ? t("restoreConfirm")
                                  : t("restore")}
                        </Button>
                    ) : null}
                </li>
            ))}
            {more ? (
                <li className="flex justify-center pt-1">
                    <Button variant="ghost" size="sm" onClick={() => void load(page + 1)}>
                        {t("loadMore")}
                    </Button>
                </li>
            ) : null}
        </ol>
    );
}

/** "What changed" in one version, against the one before it (loaded on first open). */
function VersionChanges({ version, previous }: { version: Version; previous: Version | null }) {
    const t = useTranslations("composer.editor.versions");
    const store = useEditorStore();
    const manifest = useEditor((s) => s.manifest);
    const [open, setOpen] = useState(false);
    const [summary, setSummary] = useState<ChangeSummary | null | "failed">(null);

    useEffect(() => {
        if (!open || summary !== null) return;
        let active = true;
        const read = (id: number) =>
            store.api
                .request<{ document: DesignDocument }>("GET", `versions/${id}`)
                .then((res) => (res.ok ? res.data.document : null));
        void Promise.all([read(version.id), previous ? read(previous.id) : Promise.resolve(null)]).then(([after, before]) => {
            if (!active) return;
            setSummary(after ? summarizeChanges(before, after, manifest) : "failed");
        });
        return () => {
            active = false;
        };
    }, [open, summary, store, manifest, version.id, previous]);

    return (
        <div className="mt-1">
            <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen((value) => !value)}
                className="inline-flex items-center gap-1 rounded-control text-caption font-medium text-muted-foreground hover:text-foreground"
                data-testid="composer-version-changes"
            >
                <ChevronDown aria-hidden="true" className={cn("size-3.5 transition-transform", open && "rotate-180")} />
                {t("changes")}
            </button>
            {open ? (
                <div className="mt-1.5 rounded-control bg-muted/60 p-2 text-body-sm">
                    {summary === null ? <Skeleton className="h-10 rounded-control" /> : null}
                    {summary === "failed" ? <p className="text-muted-foreground">{t("changesFailed")}</p> : null}
                    {summary && summary !== "failed" ? <SummaryList summary={summary} /> : null}
                </div>
            ) : null}
        </div>
    );
}

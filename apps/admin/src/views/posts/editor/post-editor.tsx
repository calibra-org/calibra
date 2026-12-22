"use client";

import { type PostDocument, postWordCount } from "@raayti/composer/post";
import { OverlayTarget } from "@raayti/panel-kit";
import { useTabProblem, useTabTitle } from "@raayti/panel-kit/tab";
import type { Locale } from "@raayti/shared/i18n";
import { titleParts, titleValue } from "@raayti/shared/tab";
import { useLocale, useTranslations } from "next-intl";
import { type MouseEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";

import { contentDirection, displayLocalized, readLocalized, useEditingLocale } from "#/components/localized";
import { RecordBanner } from "#/components/record/next-step";
import { useRecordForm } from "#/components/record/record-form";
import { type RecordMenuItem, RecordOverflowMenu } from "#/components/record/record-header";
import { RecordPage } from "#/components/record/record-page";
import { RecordLoadError, RecordNotFound } from "#/components/record/record-states";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import { useCopyToClipboard } from "#/components/ui/data-grid/cells/copy-button";
import { LazyPostBodyEditor } from "#/components/ui/lazy-post-editor";
import type { PostBodyEditorHandle } from "#/components/ui/rich-text/post/post-body-editor";
import { toast } from "#/components/ui/toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import {
    AlertTriangle,
    ArchiveRestore,
    Copy,
    CopyPlus,
    ExternalLink,
    Eye,
    History,
    Keyboard,
    PanelLeft,
    PanelRight,
    Target,
    Trash2,
    Undo2,
} from "#/icons";
import { apiErrorMessage } from "#/lib/api-errors";
import { formatNumber } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { runWithToast } from "#/lib/mutation-toast";
import { slugBlocksSave, type SlugState } from "#/lib/pages/page-helpers";
import {
    isLiveAffecting,
    isLivePost,
    postFieldErrors,
    postPath,
    postTitle,
    restoresLive,
    storefrontPostUrl,
} from "#/lib/posts/post-helpers";
import { outlineHeadings } from "#/lib/posts/post-text";
import {
    type PublishBlockerCode,
    publishBlockers,
    type PublishWarning,
    publishWarnings,
    readinessInput,
} from "#/lib/posts/publish-warnings";
import { crashBufferKey, type DraftSnapshot, hasUnsavedWork } from "#/lib/posts/save-state";
import { proxyErrorStatus } from "#/lib/queries/api-client";
import { usePostCategories } from "#/lib/queries/post-taxonomy";
import {
    type AdminPost,
    isPostId,
    useDiscardDraft,
    usePost,
    usePublishPost,
    useRestorePostVersion,
    useSaveDraft,
    useUpdatePost,
} from "#/lib/queries/posts";
import { useTeamMembers } from "#/lib/queries/team";
import { routes } from "#/lib/routes";
import { useCan, useShopSlug } from "#/lib/shop/shop-context";
import { useShopInfo } from "#/lib/shop/shop-info-context";
import { cn } from "#/lib/utils";
import { PostStatus } from "#/views/posts/shared/post-status";
import { UrlPath } from "#/views/posts/shared/url-path";
import { usePostActions } from "#/views/posts/shared/use-post-actions";

import { EditorSkeleton } from "./editor-skeleton";
import { FocusBar } from "./focus-bar";
import { hasChanges, metaFieldOf, postMetaValues, type PostMetaValues, postUpdateBody } from "./form";
import { type InspectorAccess, PostInspector, type InspectorTab } from "./post-inspector";
import { PostOutline } from "./post-outline";
import { type PublishChoice, type PublishMode, PublishDialog, type PublishRequest } from "./publish-dialog";
import { SaveStatePill } from "./save-state-pill";
import { isHelpKey, ShortcutsDialog } from "./shortcuts-dialog";
import { TitleField, type TitleFieldHandle } from "./title-field";
import { usePostAutosave } from "./use-post-autosave";
import { usePostPreview } from "./use-post-preview";
import { postVersionsSheet } from "./versions-sheet-definition";

/** True for ⌘⏎ / Ctrl+Enter, when the post body did not already take it (leaving a code block). */
function isPublishShortcut(event: KeyboardEvent): boolean {
    return (
        !event.defaultPrevented && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key === "Enter"
    );
}

/** True for ⌘⇧F / Ctrl+Shift+F (focus mode), when the post body did not already take it. */
function isFocusShortcut(event: KeyboardEvent): boolean {
    return (
        !event.defaultPrevented &&
        (event.metaKey || event.ctrlKey) &&
        event.shiftKey &&
        !event.altKey &&
        (event.code === "KeyF" || event.key.toLowerCase() === "f")
    );
}

/** A dropped connection usually returns by itself; only one that lasts this long reaches the tab. */
const OFFLINE_NOTICE_MS = 10_000;
/** The save states the browser tab warns about: the work on this page is not on the server. */
const TAB_PROBLEMS: ReadonlySet<string> = new Set(["error", "conflict", "offline"]);

/**
 * The post canvas: the document pane's content is the document itself, with no box. It fills the
 * pane (below `xl`, the window under the shell's top bar and the editor bar), so a press anywhere
 * below the text keeps writing, and sets the reading measure the title, the body and the formatting
 * bar share (`--doc-measure`, read by the editor frame too).
 */
const CANVAS =
    "flex shrink-0 grow flex-col [--doc-measure:44rem] min-h-[calc(100dvh-var(--record-header-height,5rem)-3.25rem)] xl:min-h-full";

/**
 * The slim formatting bar the body editor renders its toolbar into: the top of the document pane,
 * its hairline running across the pane to the inspector's divider. It sticks under the editor bar
 * while `<main>` scrolls (below `xl`) and to the top of the pane from `xl`, and is gone while the
 * toolbar is (focus mode). Its inline padding matches the reading column's, so the toolbar (capped
 * at the measure and centred) sits on the column's edges; below `md` its start side also holds the
 * gutter room the title and the text step in by (`ps-8`), so it starts where they do.
 */
const TOOLBAR_BAR = cn(
    "sticky top-(--record-header-height) z-10 min-h-11 shrink-0 xl:top-0",
    "border-border border-b bg-background ps-12 pe-4 md:px-14 has-[>.hidden]:hidden",
);

/**
 * The reading column, centred in the document pane. From `md` it holds the block gutter's room on
 * both sides (the body's text hangs the gutter into the start margin), so the text column is the
 * measure, centred; below `md` the body keeps that room inside and the title steps in to match.
 */
const READING_COLUMN = "mx-auto flex w-full max-w-[calc(var(--doc-measure)+7rem)] flex-1 flex-col px-4 pt-10 md:px-14 md:pt-14";

/**
 * Focus mode from `xl`: the outline in the margin (at least 13rem, its entries wrap to two lines),
 * the reading column in the middle. The reading column's own padding already holds the gutter, so
 * the tracks need only a small gap. The outline's text keeps the frame's 20px inset from the pane's
 * edge (14px here plus its entries' 6px pill padding); equal on both sides, so the column stays centred.
 */
const FOCUS_GRID =
    "xl:grid xl:grid-cols-[minmax(13rem,1fr)_minmax(0,calc(var(--doc-measure)+7rem))_minmax(0,1fr)] xl:gap-2 xl:px-3.5";

/**
 * Hides the inspector pane (and with it the frame's vertical hairline, its inline-start border): in
 * focus mode at every width (below `xl` it would otherwise stack under the text), and from `xl`
 * when the operator closed it with the header toggle (which only shows there). The document pane
 * then takes the whole width.
 */
function asideClass(inspectorOpen: boolean, focusMode: boolean): string | undefined {
    if (focusMode) return "[&_[data-slot=record-aside]]:hidden";
    if (!inspectorOpen) return "xl:[&_[data-slot=record-aside]]:hidden";
    return undefined;
}

/** The header primary's label: «زمان‌بندی…» once a time is picked in the inspector, else by the publish mode. */
function primaryLabel(mode: PublishMode, choice: PublishChoice | null, t: (key: string) => string): string {
    if (choice?.when === "later") return t("primary.schedule");
    if (choice?.when === "now" && mode === "schedule") return t("primary.publish");
    if (mode === "schedule") return t("primary.editSchedule");
    if (mode === "update") return t("primary.update");
    return t("primary.publish");
}

/** The body the side panels read waits this long after the last change (the checks walk the whole post). */
const SNAPSHOT_DELAY_MS = 800;

/** True for ⌘⇧\ / Ctrl+Shift+\ (the inspector toggle). */
function isInspectorShortcut(event: KeyboardEvent): boolean {
    return (
        (event.metaKey || event.ctrlKey) &&
        event.shiftKey &&
        (event.code === "Backslash" || event.key === "\\" || event.key === "|")
    );
}

/**
 * Blog → one post's editor (blog spec §5.3, archetype A): the title and the body on a centred
 * canvas, the inspector (status, address, featured image, excerpt, author, SEO) in the aside. The
 * body and title autosave as a draft (never live); the inspector is a record form saved with ⌘S.
 * Publishing goes through the publish dialog, which first saves both. An id that is not a positive
 * integer shows the not-found state without a request.
 */
export function PostEditor({ id }: { id: number }) {
    const t = useTranslations("PostEditor");
    const query = usePost(isPostId(id) ? id : null);
    /**
     * The first copy loaded: the editor screen keeps its own state after that (autosave, reloads).
     * Another post's id (a duplicate opened in place) starts over from that post's first copy.
     */
    const [loaded, setLoaded] = useState<AdminPost | null>(null);
    if (query.data !== undefined && (loaded === null || loaded.id !== query.data.id)) setLoaded(query.data);
    const initial = loaded !== null && loaded.id === id ? loaded : null;

    if (initial !== null) return <PostEditorScreen key={initial.id} initial={initial} refetch={query.refetch} />;
    if (query.data !== undefined) return <EditorSkeleton />;
    const notFound = !isPostId(id) || (query.isError && proxyErrorStatus(query.error) === 404);
    if (!notFound && !query.isError) return <EditorSkeleton />;
    return (
        <RecordPage
            archetype="single"
            header={{ title: t("resource"), back: { href: routes.posts.list.generate(), label: t("backToList") }, sticky: false }}
            main={
                notFound ? (
                    <RecordNotFound
                        resource={t("resource")}
                        backHref={routes.posts.list.generate()}
                        backLabel={t("backToList")}
                    />
                ) : (
                    <RecordLoadError onRetry={() => void query.refetch()} isRetrying={query.isRefetching} />
                )
            }
        />
    );
}

function PostEditorScreen({ initial, refetch }: { initial: AdminPost; refetch: () => Promise<{ data?: AdminPost }> }) {
    const t = useTranslations("PostEditor");
    const tp = useTranslations("Posts");
    const locale = useLocale() as Locale;
    const router = useRouter();
    const shop = useShopSlug();
    const canPublish = useCan("posts.publish");
    const canSeeTeam = useCan("team.manage");
    const { editingLocale, mainLocale } = useEditingLocale();
    /** The live copy: every mutation primes it, so the header, inspector and status follow. */
    const post = usePost(initial.id).data ?? initial;
    const actions = usePostActions();
    const update = useUpdatePost(post.id);
    const saveDraft = useSaveDraft(post.id);
    const discard = useDiscardDraft(post.id);
    const publish = usePublishPost(post.id);
    const members = useTeamMembers(canSeeTeam);
    const categories = usePostCategories();
    const storefrontOrigin = useShopInfo()?.storefrontUrl ?? null;
    const copy = useCopyToClipboard();
    /** A post's address on the shop while shoppers can read it, in the shop's main language. */
    const liveUrlOf = useCallback(
        (row: AdminPost) =>
            isLivePost(row) ? storefrontPostUrl(storefrontOrigin, row.slug, mainLocale === "en" ? "en" : "fa") : null,
        [storefrontOrigin, mainLocale],
    );

    const trashed = post.deleted_at !== null;
    const live = isLiveAffecting(post.display_status);
    const access: InspectorAccess = { canPublish, metaLocked: !canPublish && live, trashed };

    /** The body the editor shows: replaced only by an explicit reload, a discard or a recovery. */
    const [bodyValue, setBodyValue] = useState<PostDocument>(() => initial.document as unknown as PostDocument);
    const [title, setTitle] = useState(() => readLocalized(initial.title, editingLocale));
    const titleRef = useRef(title);
    const bodyValueRef = useRef(bodyValue);
    useLayoutEffect(() => {
        titleRef.current = title;
        bodyValueRef.current = bodyValue;
    }, [title, bodyValue]);
    const editorRef = useRef<PostBodyEditorHandle>(null);
    const titleFieldRef = useRef<TitleFieldHandle>(null);
    const [placeholderTitle] = useState(() => readLocalized(initial.title, editingLocale));

    /**
     * The body the inspector's outline, previews and checks read: refreshed a moment after the last
     * change, never per keystroke (reading it serializes the whole post).
     */
    const [snapshot, setSnapshot] = useState<PostDocument>(() => initial.document as unknown as PostDocument);
    const snapshotTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(
        () => () => {
            if (snapshotTimer.current !== null) clearTimeout(snapshotTimer.current);
        },
        [],
    );
    const scheduleSnapshot = useCallback(() => {
        if (snapshotTimer.current !== null) clearTimeout(snapshotTimer.current);
        snapshotTimer.current = setTimeout(() => {
            snapshotTimer.current = null;
            setSnapshot(editorRef.current?.getDocument() ?? bodyValueRef.current);
        }, SNAPSHOT_DELAY_MS);
    }, []);
    /** A body from outside (a reload, a discard, a recovery, a restored version) replaces the editor's and the panels'. */
    const replaceBody = useCallback((document: PostDocument) => {
        setBodyValue(document);
        setSnapshot(document);
    }, []);

    const read = useCallback(
        (): DraftSnapshot => ({
            document: editorRef.current?.getDocument() ?? bodyValueRef.current,
            title: { [editingLocale]: titleRef.current.trim() },
        }),
        [editingLocale],
    );
    const autosave = usePostAutosave({
        postId: initial.id,
        storageKey: crashBufferKey(shop, initial.id),
        revision: initial.revision,
        savedAt: initial.draft_saved_at,
        server: { document: initial.document, title: { [editingLocale]: readLocalized(initial.title, editingLocale) } },
        enabled: !trashed,
        read,
        onRejected: (error) =>
            toast.add({
                title: t("save.rejected"),
                description: apiErrorMessage(error),
                timeout: 8000,
                data: { tone: "error" },
            }),
        save: (body) =>
            saveDraft.mutateAsync({
                base_revision: body.base_revision,
                document: body.document as AdminPost["document"],
                title: body.title,
            }),
    });
    const markDirty = autosave.markDirty;
    const onBodyDirty = useCallback(() => {
        markDirty();
        scheduleSnapshot();
    }, [markDirty, scheduleSnapshot]);

    /** The meta form; a fresh server copy re-seeds it unless the operator is mid-edit. */
    const saved = useMemo(() => postMetaValues(post), [post]);
    const form = useForm<PostMetaValues>({ defaultValues: saved });
    useEffect(() => {
        if (!form.formState.isDirty) form.reset(saved);
    }, [saved, form]);
    /** An unpublished post's slug follows its title on the server: an untouched slug field follows too. */
    useEffect(() => {
        if (form.formState.isDirty && !form.getFieldState("slug").isDirty) form.resetField("slug", { defaultValue: post.slug });
    }, [post.slug, form]);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [slugCheck, setSlugCheck] = useState<SlugState>({ kind: "unchanged" });
    const slugReason =
        slugCheck.kind === "checking" ? t("slugChecking") : slugBlocksSave(slugCheck) ? t("slugBlocked") : undefined;

    /** PATCHes what changed in the inspector; `true` once the server holds it (or nothing changed). */
    const saveMeta = useCallback(
        async (next: PostMetaValues): Promise<boolean> => {
            const body = postUpdateBody(saved, next, editingLocale);
            if (!hasChanges(body)) {
                form.reset(next);
                return true;
            }
            try {
                const result = await update.mutateAsync(body);
                setErrors({});
                form.reset(postMetaValues(result));
                toast.add({
                    title: body.slug !== undefined ? t("savedRenamed") : t("saved"),
                    timeout: 3000,
                    data: { tone: "success" },
                });
                return true;
            } catch (error) {
                const fields: Record<string, string> = {};
                for (const [field, message] of Object.entries(postFieldErrors(error))) {
                    const mapped = metaFieldOf(field, editingLocale);
                    if (mapped !== null) fields[mapped] = message;
                }
                setErrors(fields);
                const detail = apiErrorMessage(error);
                const heading = Object.keys(fields).length > 0 ? t("fixErrors") : t("saveFailed");
                toast.add({
                    title: heading,
                    description: detail !== heading ? detail : undefined,
                    timeout: 5000,
                    data: { tone: "error" },
                });
                return false;
            }
        },
        [saved, editingLocale, update, form, t],
    );

    const unsavedBody = hasUnsavedWork(autosave.state);
    /** Images still uploading: not in the saved draft until they land, so they hold publish, preview and leave. */
    const [uploads, setUploads] = useState(0);
    /** `true` when nothing is uploading; otherwise says how many still are and answers `false`. */
    const uploadsSettled = useCallback((): boolean => {
        const count = editorRef.current?.pendingUploads() ?? 0;
        if (count === 0) return true;
        toast.add({ title: t("uploadsPending", { count }), timeout: 4000, data: { tone: "warning" } });
        return false;
    }, [t]);
    /** Heading off with the draft unsaved: save it first, and leave without asking once it lands. */
    const flushDraft = autosave.flush;
    const settleLeave = useCallback(
        async (): Promise<boolean> => (editorRef.current?.pendingUploads() ?? 0) === 0 && (await flushDraft()),
        [flushDraft],
    );
    const record = useRecordForm({
        form,
        canSave: !trashed,
        disabledReason: slugReason,
        holdLeave: unsavedBody || uploads > 0,
        settleLeave,
        fieldOrder: ["slug", `excerpt.${editingLocale}`, `seoTitle.${editingLocale}`, `seoDescription.${editingLocale}`],
        onSubmit: async (next) => {
            await saveMeta(next);
        },
    });

    const [inspectorOpen, setInspectorOpen] = useState(true);
    /** Focus mode: the body dims all but the block being written, the inspector steps aside, the outline floats. */
    const [focusMode, setFocusMode] = useState(false);
    /** The canvas's sticky formatting bar and the header's meta line: the body editor renders its toolbar and counts into them. */
    const [toolbarHost, setToolbarHost] = useState<HTMLDivElement | null>(null);
    const [countsHost, setCountsHost] = useState<HTMLSpanElement | null>(null);
    const [shortcutsOpen, setShortcutsOpen] = useState(false);
    const versions = postVersionsSheet.useSheet();
    const [inspectorTab, setInspectorTab] = useState<InspectorTab>("post");
    /**
     * What the publish dialog opened with, frozen at the click: the pre-flight warnings, the address,
     * and the time picked in the inspector's publish row (`null`: now).
     */
    const [publishTarget, setPublishTarget] = useState<{
        warnings: PublishWarning[];
        blockers: PublishBlockerCode[];
        path: string;
        choice: PublishChoice | null;
    } | null>(null);
    /** «همین حالا» or a time picked in the inspector and not yet confirmed: the primary follows it. */
    const [pendingPublish, setPendingPublish] = useState<PublishChoice | null>(null);
    const [confirm, setConfirm] = useState<"trash" | "discard" | "reload" | null>(null);

    const neverPublished = post.live === null;
    const scheduled = post.scheduled_publish_at !== null;
    const changed = post.has_unpublished_changes || record.dirty || unsavedBody;
    const publishMode: PublishMode = scheduled ? "schedule" : neverPublished ? "publish" : "update";
    const canOpenPublish =
        canPublish &&
        !trashed &&
        autosave.state.status !== "conflict" &&
        (changed || scheduled || neverPublished || pendingPublish !== null);

    /** The Persian (main-language) title as it stands: the one the API requires to publish. */
    const mainTitle = editingLocale === mainLocale ? title : readLocalized(post.title, mainLocale);
    const mainTitleRef = useRef(mainTitle);
    useLayoutEffect(() => {
        mainTitleRef.current = mainTitle;
    }, [mainTitle]);
    /** The dialog's pre-flight and the inspector's readiness meter read the same input. */
    const openPublish = useCallback(() => {
        const values = form.getValues();
        const document = editorRef.current?.getDocument() ?? bodyValueRef.current;
        setPublishTarget({
            path: postPath(values.slug || post.slug),
            warnings: publishWarnings(readinessInput(values, document, mainLocale)),
            blockers: publishBlockers({ document, title: mainTitleRef.current }),
            choice: pendingPublish,
        });
    }, [form, post.slug, mainLocale, pendingPublish]);
    const watched = useWatch({ control: form.control });
    const warnings = useMemo(
        () => publishWarnings(readinessInput(watched, snapshot, mainLocale)),
        [watched, snapshot, mainLocale],
    );
    const blockers = useMemo(() => publishBlockers({ document: snapshot, title: mainTitle }), [snapshot, mainTitle]);

    /** ⌘⏎ opens the publish dialog; ⌘⇧\ shows or hides the inspector. */
    const canOpenRef = useRef(canOpenPublish);
    const focusModeRef = useRef(focusMode);
    useLayoutEffect(() => {
        canOpenRef.current = canOpenPublish;
        focusModeRef.current = focusMode;
    }, [canOpenPublish, focusMode]);
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (isPublishShortcut(event) && canOpenRef.current) {
                event.preventDefault();
                openPublish();
            } else if (isInspectorShortcut(event)) {
                event.preventDefault();
                setInspectorOpen((open) => !open);
            } else if (isFocusShortcut(event)) {
                event.preventDefault();
                editorRef.current?.setFocusMode(!focusModeRef.current);
            } else if (isHelpKey(event)) {
                event.preventDefault();
                setShortcutsOpen(true);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [openPublish]);

    /** Saves the inspector and the draft, then publishes or schedules (one click). */
    const runPublish = async (request: PublishRequest): Promise<boolean> => {
        if (!uploadsSettled()) return false;
        if (record.dirty) {
            if (slugBlocksSave(slugCheck) || slugCheck.kind === "checking") {
                toast.add({ title: t("slugBlocked"), timeout: 4000, data: { tone: "warning" } });
                return false;
            }
            if (!(await saveMeta(form.getValues()))) return false;
        }
        if (!(await autosave.flush())) {
            toast.add({ title: t("publish.flushFailed"), timeout: 5000, data: { tone: "error" } });
            return false;
        }
        try {
            const result = await publish.mutateAsync({
                base_revision: autosave.revision(),
                note: request.note,
                publish_at: request.publishAt,
            });
            setPendingPublish(null);
            const url = request.publishAt === null ? liveUrlOf(result.post) : null;
            toast.add({
                title: request.publishAt !== null ? t("publish.scheduled") : t("publish.published"),
                timeout: url === null ? 4000 : 8000,
                data: {
                    tone: "success",
                    action:
                        url === null
                            ? undefined
                            : { label: tp("actions.viewOnStore"), onAction: () => window.open(url, "_blank", "noopener") },
                },
            });
            return true;
        } catch (error) {
            /** Someone moved the draft on: the page's conflict banner takes over (reload or overwrite). */
            if (autosave.reportConflict(error)) {
                setPublishTarget(null);
                return false;
            }
            toast.add({
                title: request.publishAt === null ? t("publish.failed") : t("publish.scheduleFailed"),
                description: apiErrorMessage(error),
                timeout: 6000,
                data: { tone: "error" },
            });
            return false;
        }
    };

    const reloadFromServer = async () => {
        const fresh = (await refetch()).data;
        if (fresh === undefined) {
            toast.add({ title: t("conflict.reloadFailed"), timeout: 4000, data: { tone: "error" } });
            return;
        }
        /** Before the editor takes the server's copy: the dropped edits stay in the crash buffer. */
        autosave.resetTo(fresh.revision, fresh.draft_saved_at, { keepLocal: true });
        replaceBody(fresh.document as unknown as PostDocument);
        setTitle(readLocalized(fresh.title, editingLocale));
    };

    const discardDraft = async () => {
        await autosave.flush();
        const result = await runWithToast(() => discard.mutateAsync(autosave.revision()), {
            success: t("discarded"),
            error: t("discardFailed"),
        });
        if (result === undefined) throw new Error("discard failed");
        replaceBody(result.document as unknown as PostDocument);
        setTitle(readLocalized(result.title, editingLocale));
        autosave.resetTo(result.revision, result.draft_saved_at);
    };

    const restoreRecovery = () => {
        const entry = autosave.recovery;
        if (entry === null) return;
        autosave.dismissRecovery();
        replaceBody(entry.document as PostDocument);
        setTitle(readLocalized(entry.title, editingLocale));
        markDirty();
    };

    const restoreVersion = useRestorePostVersion(post.id);
    /** The versions sheet's «بازگردانی»: saves the draft, restores (and publishes) the version, reloads the body. */
    const onRestoreVersion = async (versionId: number): Promise<boolean> => {
        if (!(await autosave.flush())) {
            toast.add({ title: t("versions.flushFailed"), timeout: 5000, data: { tone: "error" } });
            return false;
        }
        try {
            const result = await restoreVersion.mutateAsync({ versionId, baseRevision: autosave.revision() });
            replaceBody(result.post.document as unknown as PostDocument);
            setTitle(readLocalized(result.post.title, editingLocale));
            autosave.resetTo(result.post.revision, result.post.draft_saved_at);
            toast.add({
                title: t("versions.restored", { number: formatNumber(result.version?.number ?? 0, locale) }),
                timeout: 4000,
                data: { tone: "success" },
            });
            return true;
        } catch (error) {
            if (autosave.reportConflict(error)) {
                versions.close();
                return false;
            }
            toast.add({
                title: t("versions.restoreFailed"),
                description: apiErrorMessage(error),
                timeout: 6000,
                data: { tone: "error" },
            });
            return false;
        }
    };

    const preview = usePostPreview(post.id, autosave.flush);
    const openPreview = () => {
        if (uploadsSettled()) void preview.open();
    };
    const jumpTo = useCallback((block: number) => editorRef.current?.scrollToBlock(block), []);
    const focusTitle = useCallback(() => titleFieldRef.current?.focus("end"), []);
    const fixBlocker = useCallback(
        (code: PublishBlockerCode) => (code === "noTitle" ? focusTitle() : editorRef.current?.focus("start")),
        [focusTitle],
    );
    /** A press in the empty canvas under the text keeps writing at the end (the click must not land on nothing). */
    const continueAtEnd = (event: MouseEvent) => {
        if (trashed || event.button !== 0) return;
        event.preventDefault();
        editorRef.current?.continueAtEnd();
    };
    const fixTypography = useCallback(() => {
        editorRef.current?.fixTypography();
    }, []);
    const headings = useMemo(() => (focusMode ? outlineHeadings(snapshot) : []), [focusMode, snapshot]);
    /** The word count when focus mode was turned on: the bar counts what was written since. */
    const [focusBaseline, setFocusBaseline] = useState(0);
    const snapshotRef = useRef(snapshot);
    useLayoutEffect(() => {
        snapshotRef.current = snapshot;
    }, [snapshot]);
    useEffect(() => {
        if (focusMode) setFocusBaseline(postWordCount(snapshotRef.current));
        else if (document.fullscreenElement) void document.exitFullscreen?.();
    }, [focusMode]);
    const sessionWords = focusMode ? Math.max(0, postWordCount(snapshot) - focusBaseline) : 0;
    /** Esc leaves focus mode, unless something above the page (a dialog, a menu, a picker) is open to take it. */
    useEffect(() => {
        if (!focusMode) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            if (document.querySelector('[role="dialog"], [role="menu"], [role="listbox"], [data-popup-open]') !== null) return;
            editorRef.current?.setFocusMode(false);
        };
        /** Capture: the body editor stops Esc from bubbling, and an open menu or picker is checked above. */
        window.addEventListener("keydown", onKeyDown, true);
        return () => window.removeEventListener("keydown", onKeyDown, true);
    }, [focusMode]);

    const duplicate = async () => {
        await autosave.flush();
        const copy = await actions.duplicatePost(post.id);
        if (copy !== undefined) router.push(routes.posts.detail.generate({ id: copy.id }) as never);
    };

    const canTrash = canPublish || !live;
    const canRestore = canPublish || !restoresLive(post);
    const shortcutsItem: RecordMenuItem = {
        id: "shortcuts",
        label: t("shortcuts.title"),
        icon: <Keyboard aria-hidden="true" />,
        onSelect: () => setShortcutsOpen(true),
    };
    const liveUrl = liveUrlOf(post);
    /** The post's address on the shop (copied from the inspector even before it is live). */
    const addressUrl = storefrontPostUrl(storefrontOrigin, post.slug, mainLocale === "en" ? "en" : "fa");
    const storeItems: RecordMenuItem[] =
        liveUrl === null
            ? []
            : [
                  {
                      id: "view-on-store",
                      label: tp("actions.viewOnStore"),
                      icon: <ExternalLink aria-hidden="true" />,
                      href: liveUrl,
                      external: true,
                  },
                  {
                      id: "copy-link",
                      label: tp("actions.copyLink"),
                      icon: <Copy aria-hidden="true" />,
                      onSelect: () => copy(liveUrl),
                  },
              ];
    const overflow: RecordMenuItem[] = trashed
        ? [shortcutsItem]
        : [
              ...storeItems,
              shortcutsItem,
              {
                  id: "duplicate",
                  label: tp("actions.duplicate"),
                  icon: <CopyPlus aria-hidden="true" />,
                  onSelect: () => void duplicate(),
              },
              ...(post.live !== null && post.has_unpublished_changes
                  ? [
                        {
                            id: "discard",
                            label: t("discardDraft"),
                            icon: <Undo2 aria-hidden="true" />,
                            onSelect: () => setConfirm("discard"),
                        } satisfies RecordMenuItem,
                    ]
                  : []),
              ...(canTrash
                  ? [
                        {
                            id: "trash",
                            label: tp("actions.trash"),
                            icon: <Trash2 aria-hidden="true" />,
                            tone: "danger",
                            separatorBefore: true,
                            onSelect: () => setConfirm("trash"),
                        } satisfies RecordMenuItem,
                    ]
                  : []),
          ];

    const InspectorIcon = contentDirection(locale) === "rtl" ? PanelLeft : PanelRight;
    const headerTitle = postTitle({ ...post.title, [editingLocale]: title }, mainLocale, tp("untitled"));
    const tTab = useTranslations("Tab.live");
    const tabStatus = trashed ? "trashed" : post.display_status;
    useTabTitle(titleParts(titleValue(headerTitle, locale), tabStatus === "published" ? null : tp(`status.${tabStatus}`)));
    const saveStatus = autosave.state.status;
    useTabProblem(
        TAB_PROBLEMS.has(saveStatus) ? tTab(saveStatus as "conflict" | "error" | "offline") : null,
        saveStatus === "offline" ? OFFLINE_NOTICE_MS : 0,
    );
    const categoryNames = (categories.data ?? [])
        .filter((row) => post.category_ids.includes(row.id))
        .map((row) => displayLocalized(row.name, mainLocale, mainLocale));

    const primary = (() => {
        if (trashed) return undefined;
        if (!canPublish) {
            return (
                <Tooltip>
                    <TooltipTrigger render={<span className="inline-flex" />}>
                        <Button variant="primary" size="sm" type="button" disabled data-testid="post-publish-staff">
                            {t("primary.staffBlocked")}
                        </Button>
                    </TooltipTrigger>
                    <TooltipContent>{t("primary.staffBlockedHint")}</TooltipContent>
                </Tooltip>
            );
        }
        /** A live post with nothing new to publish: the header offers the shop instead of a dead primary. */
        if (publishMode === "update" && !changed && pendingPublish === null && liveUrl !== null) {
            return (
                <Button
                    variant="outline"
                    size="sm"
                    // oxlint-disable-next-line jsx-a11y/control-has-associated-label -- the Button renders its icon and label inside this anchor
                    render={<a href={liveUrl} target="_blank" rel="noopener noreferrer" />}
                    data-testid="post-view-on-store"
                >
                    <ExternalLink aria-hidden="true" />
                    {/** A phone keeps the title room: the button shows its icon, the label stays its name. */}
                    <span className="max-sm:sr-only">{tp("actions.viewOnStore")}</span>
                </Button>
            );
        }
        const label = primaryLabel(publishMode, pendingPublish, t);
        const button = (
            // oxlint-disable-next-line raayti/single-primary-action -- one of two exclusive branches: staff get the disabled primary above, admins this one
            <Button
                variant="primary"
                size="sm"
                type="button"
                disabled={!canOpenPublish}
                onClick={openPublish}
                data-testid="post-publish"
            >
                {label}
            </Button>
        );
        if (canOpenPublish) return button;
        return (
            <Tooltip>
                <TooltipTrigger render={<span className="inline-flex" />}>{button}</TooltipTrigger>
                <TooltipContent>{t("primary.nothingChanged")}</TooltipContent>
            </Tooltip>
        );
    })();

    const banner = (() => {
        if (trashed) {
            return (
                <RecordBanner
                    tone="warning"
                    icon={Trash2}
                    action={
                        canRestore ? (
                            <Button
                                type="button"
                                size="xs"
                                onClick={() => void actions.restorePost(post.id)}
                                data-testid="post-restore"
                            >
                                <ArchiveRestore aria-hidden="true" />
                                {tp("actions.restore")}
                            </Button>
                        ) : undefined
                    }
                >
                    {t("trashed.banner")}
                </RecordBanner>
            );
        }
        if (autosave.state.status === "conflict") {
            return (
                <RecordBanner
                    tone="warning"
                    icon={AlertTriangle}
                    action={
                        <span className="flex gap-2">
                            <Button type="button" size="xs" variant="outline" onClick={() => setConfirm("reload")}>
                                {t("conflict.reload")}
                            </Button>
                            <Button
                                type="button"
                                size="xs"
                                onClick={() => void autosave.overwrite()}
                                data-testid="post-overwrite"
                            >
                                {t("conflict.overwrite")}
                            </Button>
                        </span>
                    }
                >
                    {autosave.conflict?.name ? t("conflict.byName", { name: autosave.conflict.name }) : t("conflict.title")}
                </RecordBanner>
            );
        }
        if (autosave.recovery !== null) {
            return (
                <RecordBanner
                    tone="info"
                    action={
                        <span className="flex gap-2">
                            <Button type="button" size="xs" variant="outline" onClick={autosave.dismissRecovery}>
                                {t("recovery.dismiss")}
                            </Button>
                            <Button type="button" size="xs" onClick={restoreRecovery} data-testid="post-recover">
                                {t("recovery.restore")}
                            </Button>
                        </span>
                    }
                >
                    {t("recovery.banner")}
                </RecordBanner>
            );
        }
        return undefined;
    })();

    const dir = contentDirection(editingLocale);

    return (
        <FormProvider {...form}>
            <RecordPage
                archetype="editor"
                form={record}
                className={asideClass(inspectorOpen, focusMode)}
                header={{
                    /**
                     * The document right below already shows the title, so the full header carries a
                     * neutral label; the compact header (stuck, once the title has scrolled away)
                     * shows the post's title.
                     */
                    title:
                        title.trim() === "" ? (
                            t("metaTitle")
                        ) : (
                            <bdi className="block truncate" data-testid="post-header-title">
                                {title.trim()}
                            </bdi>
                        ),
                    back: { href: routes.posts.list.generate(), label: t("backToList") },
                    /** From `xl` the inspector's publish zone shows the status; below it, the header does. */
                    badges: (
                        <span className="inline-flex xl:hidden">
                            <PostStatus
                                status={post.display_status}
                                unpublished={post.has_unpublished_changes}
                                scheduledAt={post.scheduled_publish_at}
                            />
                        </span>
                    ),
                    subtitle: (
                        <span className="flex min-w-0 items-center gap-x-3 whitespace-nowrap">
                            <UrlPath path={postPath(post.slug)} prefixClassName="" className="shrink" />
                            {trashed ? null : (
                                <span className="inline-flex shrink-0">
                                    <SaveStatePill state={autosave.state} onRetry={autosave.retry} />
                                </span>
                            )}
                            <span
                                ref={setCountsHost}
                                className="hidden min-w-0 items-center gap-x-3 overflow-hidden text-faint empty:hidden sm:inline-flex [&>*]:whitespace-nowrap"
                                data-testid="post-counts"
                            />
                        </span>
                    ),
                    overflow: <RecordOverflowMenu items={overflow} />,
                    actions: (
                        <>
                            {record.dirty && !trashed ? (
                                <Button
                                    type="submit"
                                    form={record.formId}
                                    variant="outline"
                                    size="sm"
                                    disabled={!record.canSave}
                                    isLoading={record.isSaving}
                                    data-testid="post-save-meta"
                                >
                                    {t("saveMeta")}
                                </Button>
                            ) : null}
                            {trashed ? null : (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    isLoading={preview.busy}
                                    onClick={openPreview}
                                    data-testid="post-preview"
                                >
                                    <Eye aria-hidden="true" />
                                    {t("preview.open")}
                                </Button>
                            )}
                            <IconButton
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={t("versions.open")}
                                onClick={() => versions.open({ versionId: null })}
                                data-testid="post-versions"
                            >
                                <History className="size-4" aria-hidden="true" />
                            </IconButton>
                            {trashed ? null : (
                                <IconButton
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    aria-label={t("focusMode")}
                                    aria-pressed={focusMode}
                                    title={t("focusModeHint")}
                                    onClick={() => editorRef.current?.setFocusMode(!focusMode)}
                                    data-testid="post-focus-mode"
                                >
                                    <Target className="size-4" aria-hidden="true" />
                                </IconButton>
                            )}
                            <IconButton
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="hidden xl:inline-flex"
                                disabled={focusMode}
                                aria-label={inspectorOpen ? t("inspector.hide") : t("inspector.show")}
                                aria-pressed={inspectorOpen}
                                title={t("inspector.toggle")}
                                onClick={() => setInspectorOpen((open) => !open)}
                            >
                                <InspectorIcon className="size-4" aria-hidden="true" />
                            </IconButton>
                        </>
                    ),
                    primaryAction: primary,
                }}
                banner={banner}
                main={
                    <div data-slot="post-canvas" data-focus-mode={focusMode ? "" : undefined} className={CANVAS}>
                        <div ref={setToolbarHost} className={TOOLBAR_BAR} data-testid="post-toolbar-bar" />
                        {focusMode ? (
                            <FocusBar sessionWords={sessionWords} onExit={() => editorRef.current?.setFocusMode(false)} />
                        ) : null}
                        <div className={cn("flex flex-1 flex-col", focusMode && FOCUS_GRID)}>
                            {focusMode ? (
                                <aside className="hidden xl:block" aria-label={t("outline.title")}>
                                    <div className="sticky top-14 mt-14 flex max-h-[70vh] flex-col gap-2 overflow-y-auto">
                                        <span className="px-1.5 font-medium text-muted-foreground text-meta">
                                            {t("outline.title")}
                                        </span>
                                        <PostOutline headings={headings} onJump={jumpTo} wrap />
                                    </div>
                                </aside>
                            ) : null}
                            <div className={READING_COLUMN}>
                                <div className="ps-8 md:ps-0">
                                    <TitleField
                                        ref={titleFieldRef}
                                        value={title}
                                        dir={dir}
                                        readOnly={trashed}
                                        placeholderTitle={placeholderTitle === tp("untitled") ? placeholderTitle : undefined}
                                        onChange={(next) => {
                                            setTitle(next);
                                            markDirty();
                                        }}
                                        onEnter={() => editorRef.current?.focus("start")}
                                    />
                                </div>
                                <div className="mt-4">
                                    <LazyPostBodyEditor
                                        value={bodyValue}
                                        onDirty={onBodyDirty}
                                        onFocusModeChange={setFocusMode}
                                        onUploadsChange={setUploads}
                                        onFocusTitle={focusTitle}
                                        dir={dir}
                                        placeholder={t("bodyPlaceholder")}
                                        readOnly={trashed}
                                        editorRef={editorRef}
                                        minHeightClass="min-h-40"
                                        toolbarHost={toolbarHost}
                                        footerHost={countsHost}
                                    />
                                </div>
                                <div
                                    aria-hidden="true"
                                    className={cn("min-h-32 flex-1", !trashed && "cursor-text")}
                                    onMouseDown={continueAtEnd}
                                    data-testid="post-canvas-end"
                                />
                            </div>
                        </div>
                    </div>
                }
                aside={
                    <PostInspector
                        post={post}
                        access={access}
                        members={canSeeTeam ? members.data : undefined}
                        errors={errors}
                        slugState={slugCheck}
                        onSlugState={setSlugCheck}
                        tab={inspectorTab}
                        onTabChange={setInspectorTab}
                        document={snapshot}
                        title={title}
                        onJump={jumpTo}
                        onFixTypography={fixTypography}
                        warnings={warnings}
                        blockers={blockers}
                        onFixBlocker={fixBlocker}
                        pendingPublish={pendingPublish}
                        onPendingPublishChange={setPendingPublish}
                        onOpenPublish={openPublish}
                        addressUrl={addressUrl}
                        liveUrl={liveUrl}
                    />
                }
            >
                <OverlayTarget target={publishTarget}>
                    {(target, { open }) => (
                        <PublishDialog
                            open={open}
                            onOpenChange={(next) => !next && setPublishTarget(null)}
                            mode={publishMode}
                            path={target.path}
                            categories={categoryNames}
                            scheduledAt={post.scheduled_publish_at}
                            initialWhen={target.choice?.when}
                            initialAt={target.choice?.when === "later" ? target.choice.at : undefined}
                            warnings={target.warnings}
                            blockers={target.blockers}
                            onConfirm={runPublish}
                        />
                    )}
                </OverlayTarget>
                <postVersionsSheet.Host postId={post.id} canRestore={canPublish && !trashed} onRestore={onRestoreVersion} />
                <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
                <ConfirmDialog
                    open={confirm === "trash"}
                    onOpenChange={(next) => !next && setConfirm(null)}
                    title={tp("dialogs.trashTitle", { title: headerTitle })}
                    description={tp("dialogs.trashBody")}
                    confirmLabel={tp("dialogs.trashConfirm")}
                    cancelLabel={t("cancel")}
                    tone="warning"
                    onConfirm={async () => {
                        await autosave.flush();
                        await actions.trashPost(post.id);
                    }}
                />
                <ConfirmDialog
                    open={confirm === "discard"}
                    onOpenChange={(next) => !next && setConfirm(null)}
                    title={t("discardTitle")}
                    description={t("discardBody")}
                    confirmLabel={t("discardConfirm")}
                    cancelLabel={t("cancel")}
                    tone="danger"
                    onConfirm={discardDraft}
                />
                <ConfirmDialog
                    open={confirm === "reload"}
                    onOpenChange={(next) => !next && setConfirm(null)}
                    title={t("conflict.reloadTitle")}
                    description={t("conflict.reloadBody")}
                    confirmLabel={t("conflict.reload")}
                    cancelLabel={t("cancel")}
                    tone="warning"
                    onConfirm={reloadFromServer}
                />
            </RecordPage>
        </FormProvider>
    );
}

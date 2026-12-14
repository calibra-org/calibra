"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FormProvider, useForm } from "react-hook-form";

import { contentDirection, displayLocalized, readLocalized, useEditingLocale } from "#/components/localized";
import { RecordBanner } from "#/components/record/next-step";
import { useRecordForm } from "#/components/record/record-form";
import { type RecordMenuItem, RecordOverflowMenu } from "#/components/record/record-header";
import { RecordPage } from "#/components/record/record-page";
import { RecordLoadError, RecordNotFound } from "#/components/record/record-states";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import { LazyPostBodyEditor } from "#/components/ui/lazy-post-editor";
import type { PostBodyEditorHandle } from "#/components/ui/rich-text/post/post-body-editor";
import type { PostDocument } from "#/components/ui/rich-text/post/post-model";
import { toast } from "#/components/ui/toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import { AlertTriangle, ArchiveRestore, CopyPlus, PanelLeft, PanelRight, Trash2, Undo2 } from "#/icons";
import { useRouter } from "#/lib/i18n/navigation";
import { runWithToast } from "#/lib/mutation-toast";
import { slugBlocksSave, type SlugState } from "#/lib/pages/page-helpers";
import {
    isLiveAffecting,
    postErrorCode,
    postErrorMessage,
    postFieldErrors,
    postPath,
    postTitle,
    restoresLive,
} from "#/lib/posts/post-helpers";
import { type PublishWarning, publishWarnings } from "#/lib/posts/publish-warnings";
import { crashBufferKey, type DraftSnapshot, hasUnsavedWork } from "#/lib/posts/save-state";
import { proxyErrorStatus } from "#/lib/queries/api-client";
import { usePostCategories } from "#/lib/queries/post-taxonomy";
import {
    type AdminPost,
    isPostId,
    useDiscardDraft,
    usePost,
    usePublishPost,
    useSaveDraft,
    useUpdatePost,
} from "#/lib/queries/posts";
import { useTeamMembers } from "#/lib/queries/team";
import { routes } from "#/lib/routes";
import { useCan, useShopSlug } from "#/lib/shop/shop-context";
import { PostStatus } from "#/views/posts/shared/post-status";
import { usePostActions } from "#/views/posts/shared/use-post-actions";

import { EditorSkeleton } from "./editor-skeleton";
import { hasChanges, metaFieldOf, postMetaValues, type PostMetaValues, postUpdateBody } from "./form";
import { type InspectorAccess, PostInspector, PostStatusCard } from "./post-inspector";
import { type PublishMode, PublishDialog, type PublishRequest } from "./publish-dialog";
import { SaveStatePill } from "./save-state-pill";
import { TitleField, type TitleFieldHandle } from "./title-field";
import { usePostAutosave } from "./use-post-autosave";

/** True for ⌘⏎ / Ctrl+Enter. */
function isPublishShortcut(event: KeyboardEvent): boolean {
    return (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key === "Enter";
}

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
        save: (body) =>
            saveDraft.mutateAsync({
                base_revision: body.base_revision,
                document: body.document as AdminPost["document"],
                title: body.title,
            }),
    });
    const markDirty = autosave.markDirty;

    /** The meta form; a fresh server copy re-seeds it unless the operator is mid-edit. */
    const saved = useMemo(() => postMetaValues(post), [post]);
    const form = useForm<PostMetaValues>({ defaultValues: saved });
    useEffect(() => {
        if (!form.formState.isDirty) form.reset(saved);
    }, [saved, form]);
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
                const detail = postErrorMessage(error);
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
    const record = useRecordForm({
        form,
        canSave: !trashed,
        disabledReason: slugReason,
        holdLeave: unsavedBody,
        fieldOrder: ["slug", `excerpt.${editingLocale}`, `seoTitle.${editingLocale}`, `seoDescription.${editingLocale}`],
        onSubmit: async (next) => {
            await saveMeta(next);
        },
    });

    const [inspectorOpen, setInspectorOpen] = useState(true);
    const [inspectorTab, setInspectorTab] = useState<"post" | "seo">("post");
    /** What the publish dialog opened with: the pre-flight warnings and the address, frozen at the click. */
    const [publishTarget, setPublishTarget] = useState<{ warnings: PublishWarning[]; path: string } | null>(null);
    const [confirm, setConfirm] = useState<"trash" | "discard" | "reload" | null>(null);

    const neverPublished = post.live === null;
    const scheduled = post.scheduled_publish_at !== null;
    const changed = post.has_unpublished_changes || record.dirty || unsavedBody;
    const publishMode: PublishMode = scheduled ? "schedule" : neverPublished ? "publish" : "update";
    const canOpenPublish =
        canPublish && !trashed && autosave.state.status !== "conflict" && (changed || scheduled || neverPublished);

    const openPublish = useCallback(() => {
        const values = form.getValues();
        setPublishTarget({
            path: postPath(values.slug || post.slug),
            warnings: publishWarnings({
                document: editorRef.current?.getDocument() ?? bodyValueRef.current,
                coverMediaId: values.cover?.id ?? null,
                excerpt: readLocalized(values.excerpt, mainLocale),
                categoryIds: post.category_ids,
                seoDescription: readLocalized(values.seoDescription, mainLocale),
            }),
        });
    }, [form, post.slug, post.category_ids, mainLocale]);

    /** ⌘⏎ opens the publish dialog; ⌘⇧\ shows or hides the inspector. */
    const canOpenRef = useRef(canOpenPublish);
    useLayoutEffect(() => {
        canOpenRef.current = canOpenPublish;
    }, [canOpenPublish]);
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (isPublishShortcut(event) && canOpenRef.current) {
                event.preventDefault();
                openPublish();
            } else if (isInspectorShortcut(event)) {
                event.preventDefault();
                setInspectorOpen((open) => !open);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [openPublish]);

    /** Saves the inspector and the draft, then publishes or schedules (one click). */
    const runPublish = async (request: PublishRequest): Promise<boolean> => {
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
            await publish.mutateAsync({
                base_revision: autosave.revision(),
                note: request.note,
                publish_at: request.publishAt,
            });
            toast.add({
                title: request.publishAt !== null ? t("publish.scheduled") : t("publish.published"),
                timeout: 4000,
                data: { tone: "success" },
            });
            return true;
        } catch (error) {
            const detail = postErrorMessage(error);
            toast.add({
                title: postErrorCode(error) === "E_POST_STALE" ? t("conflict.title") : t("publish.failed"),
                description: detail,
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
        setBodyValue(fresh.document as unknown as PostDocument);
        setTitle(readLocalized(fresh.title, editingLocale));
    };

    const discardDraft = async () => {
        await autosave.flush();
        const result = await runWithToast(() => discard.mutateAsync(autosave.revision()), {
            success: t("discarded"),
            error: t("discardFailed"),
        });
        if (result === undefined) throw new Error("discard failed");
        setBodyValue(result.document as unknown as PostDocument);
        setTitle(readLocalized(result.title, editingLocale));
        autosave.resetTo(result.revision, result.draft_saved_at);
    };

    const restoreRecovery = () => {
        const entry = autosave.recovery;
        if (entry === null) return;
        autosave.dismissRecovery();
        setBodyValue(entry.document as PostDocument);
        setTitle(readLocalized(entry.title, editingLocale));
        markDirty();
    };

    const duplicate = async () => {
        await autosave.flush();
        const copy = await actions.duplicatePost(post.id);
        if (copy !== undefined) router.push(routes.posts.detail.generate({ id: copy.id }) as never);
    };

    const canTrash = canPublish || !live;
    const canRestore = canPublish || !restoresLive(post);
    const overflow: RecordMenuItem[] = trashed
        ? []
        : [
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
        const label =
            publishMode === "schedule"
                ? t("primary.editSchedule")
                : publishMode === "update"
                  ? t("primary.update")
                  : t("primary.publish");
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
                archetype="split"
                form={record}
                className={
                    inspectorOpen
                        ? undefined
                        : "xl:[&_[data-slot=record-aside]]:hidden xl:[&_[data-slot=record-main]]:col-span-full"
                }
                header={{
                    title: <bdi>{headerTitle}</bdi>,
                    back: { href: routes.posts.list.generate(), label: t("backToList") },
                    badges: (
                        <PostStatus
                            status={post.display_status}
                            unpublished={post.has_unpublished_changes}
                            scheduledAt={post.scheduled_publish_at}
                        />
                    ),
                    subtitle: (
                        <span className="inline-flex flex-wrap items-center gap-2">
                            <bdi dir="ltr">{postPath(post.slug)}</bdi>
                            {trashed ? null : <SaveStatePill state={autosave.state} onRetry={autosave.retry} />}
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
                            <IconButton
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="hidden xl:inline-flex"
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
                lead={<PostStatusCard post={post} access={access} />}
                main={
                    <div className="mx-auto flex w-full max-w-[42rem] flex-col gap-4 py-2">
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
                        <LazyPostBodyEditor
                            value={bodyValue}
                            onDirty={markDirty}
                            onFocusTitle={() => titleFieldRef.current?.focus("end")}
                            dir={dir}
                            placeholder={t("bodyPlaceholder")}
                            readOnly={trashed}
                            editorRef={editorRef}
                            minHeightClass="min-h-[28rem]"
                        />
                    </div>
                }
                aside={
                    <PostInspector
                        post={post}
                        access={access}
                        members={canSeeTeam ? members.data : undefined}
                        errors={errors}
                        onSlugState={setSlugCheck}
                        tab={inspectorTab}
                        onTabChange={setInspectorTab}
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
                            warnings={target.warnings}
                            onConfirm={runPublish}
                        />
                    )}
                </OverlayTarget>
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

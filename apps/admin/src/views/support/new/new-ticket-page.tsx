"use client";

import type { Locale } from "@raayti/shared/i18n";
import { lightMarkdownToText } from "@raayti/shared/light-markdown";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { LeaveGuardBoundary, useLeaveGuardController } from "#/components/record/leave-guard";
import { NextStepCallout } from "#/components/record/next-step";
import { RecordCard } from "#/components/record/record-card";
import { RecordPage } from "#/components/record/record-page";
import { RecordPageSkeleton } from "#/components/record/record-skeleton";
import { SettingRow, SettingRowGroup } from "#/components/record/setting-row";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Kbd } from "#/components/ui/kbd";
import { LazySupportEditor, type SupportEditorHandle } from "#/components/ui/lazy-support-editor";
import { Spinner } from "#/components/ui/spinner";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { AlertTriangle, Camera, Check, Clock, List, Paperclip, PenLine, Send } from "#/icons";
import { usePathname, useRouter } from "#/lib/i18n/navigation";
import { proxyErrorMessage, proxyErrorStatus } from "#/lib/queries/api-client";
import { recentFailedRequests } from "#/lib/queries/query-errors";
import {
    type SupportImpact,
    type SupportTicket,
    type SupportTicketSummary,
    useAddToSupportTicket,
    useCreateSupportTicket,
    useSubscribeIncident,
    useSupportDeflect,
    useSupportMeta,
    useSupportSuggest,
} from "#/lib/queries/support";
import { routes } from "#/lib/routes";
import { useShop, useShopSlug } from "#/lib/shop/shop-context";
import { useShopInfo } from "#/lib/shop/shop-info-context";
import { DEFAULT_ATTACHMENT_LIMITS } from "#/lib/support/attachments";
import { captureContext, type ContextKey, type SupportContext, withoutContextKey } from "#/lib/support/context";
import { clearSupportDraft, readSupportDraft, writeSupportDraft } from "#/lib/support/draft";
import { parseNewTicketSearch, type SupportEntry } from "#/lib/support/entry";
import { deriveSubject } from "#/lib/support/subject";

import { AttachmentDropArea, AttachmentTray, useAttachmentPickers, useAttachmentQueue } from "../parts/attachments";
import { ContextChips } from "../parts/context-chips";
import { HoursCard } from "../parts/hours-card";
import { type LinkedRef, LinkedRecordsField, useRefLabel } from "../parts/linked-records";
import { SideRail } from "../parts/side-rail";
import { ImpactCards, TopicChips, TopicFields, TopicSourceHint } from "../parts/start-fields";
import { useMomentText } from "../reply-by";

import { NewTicketSuccess } from "./new-ticket-success";

/** Impact → the priority it starts at, to pick the default card from a topic's default priority. */
const PRIORITY_IMPACT: Record<string, SupportImpact> = {
    urgent: "shop_down",
    high: "feature_broken",
    normal: "workaround",
    low: "question",
};

/** How long the typed text must settle before the live suggestions refresh. */
const SUGGEST_DEBOUNCE_MS = 450;

/**
 * The «تیکت جدید» page (`/support/new`, `docs/support.md` §2 "Start flow: one page, one screen, no
 * wizard"). Every entry point opens it with the topic, record, failed request and the page the member
 * came from in the query (`#/lib/support/entry`); «انصراف» and the back arrow return there. Describe first; the topic is guessed live from the text and the page and confirmed with
 * one tap; the impact cards replace a priority field; the side rail offers help and catches
 * duplicates without ever blocking «ارسال». The draft autosaves per shop, unsent text is guarded,
 * and a sent ticket shows its number, the reply-by promise and a short undo window in place.
 */
export function NewTicketPage(): ReactNode {
    const searchParams = useSearchParams();
    const { entry, from } = useMemo(() => parseNewTicketSearch(searchParams), [searchParams]);
    const meta = useSupportMeta();
    if (meta.data === undefined) {
        if (meta.isError) {
            return (
                <LoadError
                    onRetry={() => {
                        void meta.refetch();
                    }}
                />
            );
        }
        return <RecordPageSkeleton archetype="split" mainCards={3} asideCards={2} />;
    }
    return <NewTicketForm entry={entry} from={from} />;
}

function LoadError({ onRetry }: { onRetry: () => void }) {
    const t = useTranslations("Support.new");
    return (
        <div className="grid min-h-80 place-items-center p-6 text-center">
            <div className="flex flex-col items-center gap-3">
                <AlertTriangle className="size-5 text-danger" aria-hidden="true" />
                <p className="text-ui">{t("loadFailed")}</p>
                <Button size="sm" variant="outline" onClick={onRetry}>
                    {t("retry")}
                </Button>
            </div>
        </div>
    );
}

function NewTicketForm({ entry, from }: { entry: SupportEntry; from: string | null }) {
    const t = useTranslations("Support.new");
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const { membership, planName } = useShop();
    const shopInfo = useShopInfo();
    const router = useRouter();
    /** The page the member reported from: the ticket's `page` context and where leaving goes back to. */
    const pathname = usePathname();
    const origin = from ?? pathname;
    const backHref = from ?? routes.support.list.generate();
    const meta = useSupportMeta().data!;
    const moment = useMomentText();

    const [draft] = useState(() => readSupportDraft(shop));
    const [body, setBody] = useState(draft?.body ?? "");
    const [subject, setSubject] = useState(draft?.subject ?? "");
    const [editingSubject, setEditingSubject] = useState((draft?.subject ?? "").length > 0);
    const [chosenTopic, setChosenTopic] = useState<string | null>(entry.topic ?? draft?.topic ?? null);
    const [impact, setImpact] = useState<SupportImpact | null>((draft?.impact as SupportImpact | null) ?? null);
    const [fields, setFields] = useState<Record<string, string>>({});
    const [refs, setRefs] = useState<LinkedRef[]>(entry.ref ? [{ ...entry.ref, label: null }] : []);
    const [shared, setShared] = useState(true);
    const [access, setAccess] = useState(false);
    const [incidentHidden, setIncidentHidden] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [sent, setSent] = useState<SupportTicket | null>(null);
    const [addingTo, setAddingTo] = useState<number | null>(null);
    const [savedAt, setSavedAt] = useState<string | null>(draft?.savedAt ?? null);
    const [context, setContext] = useState<SupportContext>(() =>
        captureContext({
            page: from,
            role: membership.role,
            plan: planName ?? null,
            userAgent: typeof navigator === "undefined" ? null : navigator.userAgent,
            screen: typeof window === "undefined" ? null : { width: window.screen.width, height: window.screen.height },
            appBuild: process.env.NEXT_PUBLIC_APP_BUILD ?? null,
            locale,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? null,
            failedRequests: recentFailedRequests(),
        }),
    );

    const prefilledLabel = useRefLabel(entry.ref ?? null);
    /** The prefilled record's name arrives after the page opens; it is read in, never copied into state. */
    const shownRefs = refs.map((ref) =>
        ref.label === null && entry.ref !== undefined && ref.kind === entry.ref.kind && ref.id === entry.ref.id
            ? { ...ref, label: prefilledLabel }
            : ref,
    );

    const queue = useAttachmentQueue({
        maxFiles: meta.limits.attachments_per_message ?? DEFAULT_ATTACHMENT_LIMITS.maxFiles,
        maxBytes: meta.limits.attachment_max_bytes ?? DEFAULT_ATTACHMENT_LIMITS.maxBytes,
        types: meta.limits.attachment_types ?? DEFAULT_ATTACHMENT_LIMITS.types,
    });
    const pickers = useAttachmentPickers(queue, meta.limits.attachment_types ?? DEFAULT_ATTACHMENT_LIMITS.types);

    /** The description without its markup: what the length checks, the suggestions and deflection read. */
    const plain = useMemo(() => lightMarkdownToText(body).trim(), [body]);
    const editorRef = useRef<SupportEditorHandle | null>(null);
    /** The text the suggestions read, once it settles. */
    const [settled, setSettled] = useState(plain);
    useEffect(() => {
        const timer = setTimeout(() => setSettled(plain), SUGGEST_DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [plain]);
    const typed = settled.length >= 8;
    const suggest = useSupportSuggest(
        {
            q: typed ? settled : "",
            category: chosenTopic,
            ref: refs[0] ? { kind: refs[0].kind, id: refs[0].id } : null,
            route: origin,
        },
        sent === null && (typed || refs.length > 0 || from !== null),
    );

    const inferred = suggest.data?.inferred_category ?? null;
    const topicKey = chosenTopic ?? inferred;
    const topic = meta.topics.find((item) => item.key === topicKey) ?? null;
    const topicSource: "route" | "keywords" | "both" | "entry" | null =
        chosenTopic !== null ? (entry.topic === chosenTopic ? "entry" : null) : (suggest.data?.inferred_from ?? null);
    const defaultImpact = topic ? (PRIORITY_IMPACT[topic.default_priority] ?? "workaround") : "workaround";
    const effectiveImpact = impact ?? defaultImpact;
    const impactCard = meta.impacts.find((card) => card.impact === effectiveImpact) ?? null;
    const incident = incidentHidden ? null : (meta.incidents[0] ?? null);
    const derived = useMemo(() => deriveSubject(body, meta.limits.subject_max ?? 80), [body, meta.limits.subject_max]);
    const bodyMin = meta.limits.body_min ?? 10;
    const bodyMax = meta.limits.body_max ?? 10_000;
    const tooShort = [...plain].length < bodyMin;
    const tooLong = [...body.trim()].length > bodyMax;

    /** Draft autosave: the text, subject, topic and impact, per shop, a moment after each change. */
    useEffect(() => {
        if (sent !== null) return;
        const timer = setTimeout(() => {
            writeSupportDraft(shop, { body, subject: editingSubject ? subject : "", topic: chosenTopic, impact });
            if (body.trim().length > 0) setSavedAt(new Date().toISOString());
        }, 600);
        return () => clearTimeout(timer);
    }, [body, subject, editingSubject, chosenTopic, impact, shop, sent]);

    const guard = useLeaveGuardController(sent === null && (body.trim().length > 0 || queue.items.length > 0));
    /** «انصراف» and the back arrow: asks first while there is unsent text or files. */
    const close = () => guard.leave(() => router.push(backHref as never));
    /** After a send, a deflection or an undo: nothing is left to lose. */
    const leaveNow = () => router.push(backHref as never);

    const create = useCreateSupportTicket();
    const addTo = useAddToSupportTicket();
    const deflect = useSupportDeflect();
    const subscribe = useSubscribeIncident();

    const submit = async () => {
        setError(null);
        if (tooShort) {
            setError(t("errors.tooShort", { count: bodyMin }));
            return;
        }
        if (tooLong) {
            setError(t("errors.tooLong", { count: bodyMax }));
            return;
        }
        if (queue.uploading) {
            setError(t("errors.uploading"));
            return;
        }
        try {
            const payload = await create.mutateAsync({
                body: body.trim(),
                subject: editingSubject && subject.trim().length > 0 ? subject.trim() : undefined,
                category_key: topicKey ?? undefined,
                impact: effectiveImpact,
                fields: Object.fromEntries(Object.entries(fields).filter(([, value]) => value.trim().length > 0)),
                linked_refs: refs.map(({ kind, id }) => ({ kind, id })),
                context: context as Record<string, unknown>,
                attachment_ids: queue.ids,
                shared_with_shop: shared,
                access_grant: access || undefined,
            });
            clearSupportDraft(shop);
            setSent(payload.data);
        } catch (failure) {
            const status = proxyErrorStatus(failure);
            setError(
                status === 429
                    ? (proxyErrorMessage(failure) ?? t("errors.limit"))
                    : (proxyErrorMessage(failure) ?? t("errors.generic")),
            );
        }
    };

    /** «افزودن به آن»: the description (and files) go to the open ticket instead of a new one. */
    const addToTicket = async (ticket: SupportTicketSummary) => {
        setError(null);
        if (tooShort) {
            setError(t("errors.tooShort", { count: bodyMin }));
            return;
        }
        if (tooLong) {
            setError(t("errors.tooLong", { count: bodyMax }));
            return;
        }
        if (queue.uploading) {
            setError(t("errors.uploading"));
            return;
        }
        setAddingTo(ticket.id);
        try {
            const payload = await addTo.mutateAsync({ id: ticket.id, body: body.trim(), attachment_ids: queue.ids });
            clearSupportDraft(shop);
            setSent(payload.data);
        } catch (failure) {
            setError(proxyErrorMessage(failure) ?? t("errors.generic"));
        } finally {
            setAddingTo(null);
        }
    };

    const solved = (input: { snippetId?: number; incidentId?: number }) => {
        void deflect
            .mutateAsync({
                snippet_id: input.snippetId,
                incident_id: input.incidentId,
                category_key: topicKey ?? undefined,
                query: plain.slice(0, 2000) || undefined,
            })
            .catch(() => undefined);
        clearSupportDraft(shop);
        toast.add({ title: t("deflected"), timeout: 3000, data: { tone: "success" } });
        leaveNow();
    };

    /** ⌘/Ctrl+Enter sends from the subject (the description's editor has its own shortcut). */
    const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            void submit();
        }
    };

    if (sent !== null) {
        return <NewTicketSuccess ticket={sent} added={sent.messages.length > 1} onClose={leaveNow} />;
    }

    const removeContext = (key: ContextKey) => setContext((current) => withoutContextKey(current, key));
    const busy = create.isPending || addingTo !== null;
    const replyBy = impactCard?.expected_first_reply_at ?? null;
    const offHours = !meta.hours.open_now && effectiveImpact !== "shop_down";

    const promise =
        offHours && meta.hours.next_open_at
            ? { label: t("promise.back"), when: moment(meta.hours.next_open_at) }
            : replyBy
              ? { label: t("promise.until"), when: moment(replyBy) }
              : { label: null, when: t("footer.soon") };

    const sendButton = (
        <Button
            variant="primary"
            size="sm"
            onClick={() => void submit()}
            disabled={busy}
            aria-keyshortcuts="Control+Enter Meta+Enter"
        >
            {create.isPending ? <Spinner size="xs" /> : <Send className="size-4 rtl:-scale-x-100" aria-hidden="true" />}
            {t("send")}
            <Kbd keys="Mod+Enter" size="sm" className="max-sm:hidden" />
        </Button>
    );

    const suggestions = (
        <SideRail
            suggest={suggest.data}
            loading={suggest.isFetching}
            typed={typed}
            onSolved={solved}
            onAddToTicket={(ticket) => void addToTicket(ticket)}
            addingTo={addingTo}
        />
    );

    return (
        <LeaveGuardBoundary guard={guard}>
            <RecordPage
                archetype="split"
                header={{
                    title: t("title"),
                    subtitle: t("subtitle"),
                    back: { href: backHref, label: t("close") },
                    actions: (
                        <Button variant="ghost" size="sm" onClick={() => void close()}>
                            {t("cancel")}
                        </Button>
                    ),
                    primaryAction: sendButton,
                }}
                banner={
                    error || incident ? (
                        <div className="flex flex-col gap-3">
                            {error ? (
                                <div role="alert">
                                    <NextStepCallout tone="danger" title={error} />
                                </div>
                            ) : null}
                            {incident ? (
                                <NextStepCallout
                                    tone="warning"
                                    title={`${incident.title} · ${t(`incident.status.${incident.status}` as never)}`}
                                    body={incident.latest_update?.body ?? incident.body}
                                    action={
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <Button
                                                size="xs"
                                                variant="outline"
                                                disabled={incident.subscribed || subscribe.isPending}
                                                onClick={() =>
                                                    void subscribe
                                                        .mutateAsync({ id: incident.id })
                                                        .then(() =>
                                                            toast.add({
                                                                title: t("incident.following"),
                                                                timeout: 3000,
                                                                data: { tone: "success" },
                                                            }),
                                                        )
                                                        .catch(() =>
                                                            toast.add({
                                                                title: t("errors.generic"),
                                                                timeout: 3000,
                                                                data: { tone: "error" },
                                                            }),
                                                        )
                                                }
                                            >
                                                {incident.subscribed ? t("incident.subscribed") : t("incident.follow")}
                                            </Button>
                                            <Button size="xs" variant="ghost" onClick={() => setIncidentHidden(true)}>
                                                {t("incident.somethingElse")}
                                            </Button>
                                        </div>
                                    }
                                />
                            ) : null}
                        </div>
                    ) : undefined
                }
                main={
                    <>
                        <RecordCard
                            title={<label htmlFor="support-new-body">{t("body.label")}</label>}
                            description={t("body.description")}
                            action={
                                <Button
                                    size="xs"
                                    variant="ghost"
                                    onClick={() =>
                                        setBody((current) =>
                                            current.trim().length === 0
                                                ? t("body.template")
                                                : `${current.trimEnd()}\n\n${t("body.template")}`,
                                        )
                                    }
                                >
                                    <List className="size-3.5" aria-hidden="true" />
                                    {t("body.templateChip")}
                                </Button>
                            }
                            bodyClassName="gap-3"
                        >
                            <AttachmentDropArea queue={queue} className="rounded-md">
                                <LazySupportEditor
                                    id="support-new-body"
                                    handleRef={editorRef}
                                    value={body}
                                    onChange={setBody}
                                    // oxlint-disable-next-line jsx-a11y/no-autofocus -- describe-first: the page opens to write the problem, so the description takes focus
                                    autoFocus
                                    label={t("body.label")}
                                    placeholder={t("body.placeholder")}
                                    onSubmit={() => void submit()}
                                    onFiles={queue.add}
                                    invalid={error !== null && (tooShort || tooLong)}
                                    describedBy="support-new-body-hint"
                                    maxLength={bodyMax}
                                    bugTemplate={t("body.template")}
                                    footer={queue.items.length > 0 ? <AttachmentTray queue={queue} /> : null}
                                    toolbarEnd={
                                        <>
                                            <Button size="xs" variant="ghost" onClick={pickers.chooseFile}>
                                                <Paperclip className="size-3.5" aria-hidden="true" />
                                                {t("attach")}
                                            </Button>
                                            <Button
                                                size="xs"
                                                variant="ghost"
                                                onClick={pickers.takePhoto}
                                                className="pointer-fine:hidden"
                                            >
                                                <Camera className="size-3.5" aria-hidden="true" />
                                                {t("camera")}
                                            </Button>
                                        </>
                                    }
                                />
                            </AttachmentDropArea>
                            <p
                                id="support-new-body-hint"
                                className="flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-muted-foreground"
                            >
                                <span>{t("body.hint")}</span>
                                {savedAt && body.trim().length > 0 ? (
                                    <span className="ms-auto inline-flex items-center gap-1 text-faint">
                                        <Check className="size-3.5" aria-hidden="true" />
                                        {t("footer.draftSaved")}
                                    </span>
                                ) : null}
                            </p>
                            {pickers.inputs}
                            <SubjectLine
                                derived={derived}
                                value={subject}
                                editing={editingSubject}
                                max={meta.limits.subject_max ?? 80}
                                onEdit={() => {
                                    setSubject(derived);
                                    setEditingSubject(true);
                                }}
                                onChange={setSubject}
                                onKeyDown={onKeyDown}
                            />
                        </RecordCard>

                        <div className="xl:hidden">{suggestions}</div>

                        <RecordCard
                            title={t("topic.label")}
                            description={topicSource ? <TopicSourceHint source={topicSource} /> : t("topic.hint")}
                        >
                            <TopicChips topics={meta.topics} value={topicKey} inferred={inferred} onChange={setChosenTopic} />
                            {topic && topic.fields.length > 0 ? (
                                <div className="border-border-subtle border-t pt-4">
                                    <TopicFields
                                        topic={topic}
                                        values={fields}
                                        onChange={(key, value) => setFields((current) => ({ ...current, [key]: value }))}
                                        domainHint={shopInfo?.storefrontUrl ? new URL(shopInfo.storefrontUrl).host : null}
                                    />
                                </div>
                            ) : null}
                        </RecordCard>

                        <RecordCard title={t("impact.label")} description={t("impact.hint")}>
                            <ImpactCards impacts={meta.impacts} value={effectiveImpact} onChange={setImpact} />
                        </RecordCard>

                        <RecordCard title={t("refs.label")} description={t("refs.hint")}>
                            <LinkedRecordsField value={shownRefs} onChange={setRefs} max={meta.limits.linked_refs_max ?? 10} />
                            <ContextChips context={context} onRemove={removeContext} />
                        </RecordCard>
                    </>
                }
                aside={
                    <>
                        <RecordCard title={t("promise.title")}>
                            <div className="flex items-start gap-3">
                                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-inset text-muted-foreground">
                                    <Clock className="size-4" aria-hidden="true" />
                                </span>
                                <div className="flex min-w-0 flex-col gap-0.5">
                                    {promise.label ? <p className="text-meta text-muted-foreground">{promise.label}</p> : null}
                                    <p className="font-semibold text-heading leading-6">{promise.when}</p>
                                    <p className="text-meta text-muted-foreground">
                                        {t("promise.basis", { impact: t(`impact.options.${effectiveImpact}` as never) })}
                                    </p>
                                </div>
                            </div>
                            <HoursCard hours={meta.hours} />
                        </RecordCard>
                        <div className="max-xl:hidden">{suggestions}</div>
                        <RecordCard title={t("sharing.title")}>
                            <SettingRowGroup>
                                <SettingRow
                                    htmlFor="support-new-shared"
                                    control={
                                        <Switch
                                            id="support-new-shared"
                                            checked={shared}
                                            onCheckedChange={(next) => setShared(next === true)}
                                            aria-describedby="support-new-shared-hint"
                                        />
                                    }
                                    label={t("shared.label")}
                                    hint={t("shared.description")}
                                />
                                <SettingRow
                                    htmlFor="support-new-access"
                                    control={
                                        <Switch
                                            id="support-new-access"
                                            checked={access}
                                            onCheckedChange={(next) => setAccess(next === true)}
                                            aria-describedby="support-new-access-hint"
                                        />
                                    }
                                    label={t("access.label")}
                                    hint={t("access.description", { hours: meta.limits.access_grant_hours ?? 72 })}
                                />
                            </SettingRowGroup>
                        </RecordCard>
                    </>
                }
            />
        </LeaveGuardBoundary>
    );
}

/** «موضوع: …» derived from the first sentence; one click makes it an editable field. */
function SubjectLine({
    derived,
    value,
    editing,
    max,
    onEdit,
    onChange,
    onKeyDown,
}: {
    derived: string;
    value: string;
    editing: boolean;
    max: number;
    onEdit: () => void;
    onChange: (value: string) => void;
    onKeyDown: (event: KeyboardEvent) => void;
}) {
    const t = useTranslations("Support.new.subject");
    const input = useRef<HTMLInputElement>(null);
    useEffect(() => {
        if (editing) input.current?.focus();
    }, [editing]);
    if (editing) {
        return (
            <div className="flex flex-col gap-1.5">
                <label htmlFor="support-new-subject" className="font-medium text-ui">
                    {t("label")}
                </label>
                <Input
                    id="support-new-subject"
                    ref={input}
                    value={value}
                    maxLength={max}
                    onChange={(event) => onChange(event.target.value)}
                    onKeyDown={onKeyDown}
                />
            </div>
        );
    }
    if (derived.length === 0) return null;
    return (
        <p className="flex min-w-0 items-center gap-1 text-meta text-muted-foreground">
            <span className="shrink-0">{t("label")}:</span>
            <span className="truncate text-foreground">{derived}</span>
            <Button size="xs" variant="ghost" onClick={onEdit} className="shrink-0">
                <PenLine className="size-3.5" aria-hidden="true" />
                {t("edit")}
            </Button>
        </p>
    );
}

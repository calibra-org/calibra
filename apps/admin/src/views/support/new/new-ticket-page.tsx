"use client";

import type { Locale } from "@raayti/shared/i18n";
import { lightMarkdownToText } from "@raayti/shared/light-markdown";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { createElement, type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { Disclosure } from "#/components/record/disclosure";
import { LeaveGuardBoundary, useLeaveGuardController } from "#/components/record/leave-guard";
import { NextStepCallout, RecordBanner } from "#/components/record/next-step";
import { RecordCard } from "#/components/record/record-card";
import { RecordPage } from "#/components/record/record-page";
import { RecordPageSkeleton } from "#/components/record/record-skeleton";
import { SettingRow, SettingRowGroup } from "#/components/record/setting-row";
import { Button, IconButton } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { Kbd } from "#/components/ui/kbd";
import { LazySupportEditor, type SupportEditorHandle } from "#/components/ui/lazy-support-editor";
import { Popover, PopoverContent, PopoverTrigger } from "#/components/ui/popover";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Spinner } from "#/components/ui/spinner";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { AlertTriangle, Camera, Check, Clock, List, Paperclip, Send, Sparkles, X } from "#/icons";
import { formatNumber } from "#/lib/format";
import { usePathname, useRouter } from "#/lib/i18n/navigation";
import { proxyErrorMessage, proxyErrorStatus } from "#/lib/queries/api-client";
import { recentFailedRequests } from "#/lib/queries/query-errors";
import {
    type SupportMeta,
    type SupportTicket,
    type SupportTicketSummary,
    useAddToSupportTicket,
    useCreateSupportTicket,
    useSubscribeIncident,
    useUnsubscribeIncident,
    useSupportDeflect,
    useSupportMeta,
    useSupportSuggest,
} from "#/lib/queries/support";
import { routes } from "#/lib/routes";
import { useShop, useShopSlug } from "#/lib/shop/shop-context";
import { useShopInfo } from "#/lib/shop/shop-info-context";
import { DEFAULT_ATTACHMENT_LIMITS } from "#/lib/support/attachments";
import { captureContext, contextChipKeys, type ContextKey, type SupportContext, withoutContextKey } from "#/lib/support/context";
import { clearSupportDraft, readSupportDraft, writeSupportDraft } from "#/lib/support/draft";
import { parseNewTicketSearch, type SupportEntry } from "#/lib/support/entry";
import {
    expectedPriority,
    initialIntent,
    intentShowsTopic,
    intentTopic,
    PRIORITY_IMPACT,
    SUPPORT_INTENTS,
    type SupportIntent,
} from "#/lib/support/intent";
import { cn } from "#/lib/utils";

import { AttachmentDropArea, AttachmentTray, useAttachmentPickers, useAttachmentQueue } from "../parts/attachments";
import { ContextChips } from "../parts/context-chips";
import { HoursCard } from "../parts/hours-card";
import { type LinkedRef, LinkedRecordsField, useRefLabel } from "../parts/linked-records";
import { SideRail } from "../parts/side-rail";
import { TopicChips, TopicFields, topicName } from "../parts/start-fields";
import { useDurationText, useMomentText } from "../reply-by";
import { topicIcon } from "../topic-icon";

import { NewTicketSuccess } from "./new-ticket-success";

/** How long the typed text must settle before the live suggestions refresh. */
const SUGGEST_DEBOUNCE_MS = 450;

/**
 * The «تیکت جدید» page (`/support/new`, `docs/support.md` §2 "Start flow: one page, one screen, no
 * wizard"). Every entry point opens it with the topic, record, failed request and the page the member
 * came from in the query (`#/lib/support/entry`); «انصراف» and the back arrow return there.
 *
 * Intent first (problem, question or feedback), then one editor whose heading and example follow
 * that choice. The topic is guessed live and shown as one line with «تغییر»; feedback files itself.
 * There is no title (the API derives one) and no priority picker: priority is Raayti's call, and the
 * one honest emergency path is the problem intent's «فروشگاه کلاً از کار افتاده» checkbox. Linked
 * records, page context and sharing wait behind two collapsed rows. The aside holds one reply-by
 * promise for the whole ticket and, only once there is something to offer, «شاید کمک کند». The
 * draft autosaves per shop, unsent text is guarded, and a sent ticket shows its number, the reply-by
 * promise and a short undo window in place.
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

    const [draft] = useState(() => readSupportDraft(shop));
    const [body, setBody] = useState(draft?.body ?? "");
    const [intent, setIntent] = useState<SupportIntent>(() => initialIntent(draft?.intent, entry.topic));
    const [chosenTopic, setChosenTopic] = useState<string | null>(entry.topic ?? draft?.topic ?? null);
    const [topicOpen, setTopicOpen] = useState(false);
    const [emergency, setEmergency] = useState(draft?.emergency === true);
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
    const showsTopic = intentShowsTopic(intent);
    const suggest = useSupportSuggest(
        {
            q: typed ? settled : "",
            category: showsTopic ? chosenTopic : null,
            ref: refs[0] ? { kind: refs[0].kind, id: refs[0].id } : null,
            route: origin,
        },
        sent === null && (typed || refs.length > 0 || from !== null),
    );

    const inferred = suggest.data?.inferred_category ?? null;
    const topicKeys = useMemo(() => meta.topics.map((item) => item.key), [meta.topics]);
    const topicKey = intentTopic({ intent, chosen: chosenTopic, inferred, topicKeys });
    const topic = meta.topics.find((item) => item.key === topicKey) ?? null;
    const guessed = showsTopic && chosenTopic === null && topicKey !== null;
    const isEmergency = intent === "problem" && emergency;
    const priority = expectedPriority({ emergency: isEmergency, topicPriority: topic?.default_priority });
    const activeIncident = meta.incidents[0] ?? null;
    const incident = incidentHidden ? null : activeIncident;
    const bodyMin = meta.limits.body_min ?? 10;
    const bodyMax = meta.limits.body_max ?? 10_000;
    const tooShort = [...plain].length < bodyMin;
    const tooLong = [...body.trim()].length > bodyMax;

    /** Draft autosave: the text, intent, chosen topic and emergency switch, per shop, a moment after each change. */
    useEffect(() => {
        if (sent !== null) return;
        const timer = setTimeout(() => {
            writeSupportDraft(shop, { body, intent, topic: chosenTopic, emergency });
            if (body.trim().length > 0) setSavedAt(new Date().toISOString());
        }, 600);
        return () => clearTimeout(timer);
    }, [body, intent, chosenTopic, emergency, shop, sent]);

    const guard = useLeaveGuardController(sent === null && (body.trim().length > 0 || queue.items.length > 0));
    /** «انصراف» and the back arrow: asks first while there is unsent text or files. */
    const close = () => guard.leave(() => router.push(backHref as never));
    /** After a send, a deflection or an undo: nothing is left to lose. */
    const leaveNow = () => router.push(backHref as never);

    const create = useCreateSupportTicket();
    const addTo = useAddToSupportTicket();
    const deflect = useSupportDeflect();
    const subscribe = useSubscribeIncident();
    const unsubscribe = useUnsubscribeIncident();

    /** The checks both «ارسال» and «افزودن به همان تیکت» run first; an error string, or null to go on. */
    const blocked = (): string | null => {
        if (tooShort) return t("errors.tooShort", { count: bodyMin });
        if (tooLong) return t("errors.tooLong", { count: bodyMax });
        if (queue.uploading) return t("errors.uploading");
        return null;
    };

    const submit = async () => {
        setError(null);
        const problem = blocked();
        if (problem !== null) {
            setError(problem);
            return;
        }
        try {
            const payload = await create.mutateAsync({
                body: body.trim(),
                category_key: topicKey ?? undefined,
                impact: isEmergency ? "shop_down" : undefined,
                fields: topic
                    ? Object.fromEntries(Object.entries(fields).filter(([, value]) => value.trim().length > 0))
                    : undefined,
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
        const problem = blocked();
        if (problem !== null) {
            setError(problem);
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

    /** «خبرم کنید» toggles: following again stops it. */
    const follow = (id: number, subscribed: boolean) =>
        void (subscribed ? unsubscribe : subscribe)
            .mutateAsync({ id })
            .then(() =>
                toast.add({
                    title: t(subscribed ? "incident.unfollowed" : "incident.following"),
                    timeout: 3000,
                    data: { tone: "success" },
                }),
            )
            .catch(() => toast.add({ title: t("errors.generic"), timeout: 3000, data: { tone: "error" } }));

    if (sent !== null) {
        return <NewTicketSuccess ticket={sent} added={sent.messages.length > 1} onClose={leaveNow} />;
    }

    const removeContext = (key: ContextKey) => setContext((current) => withoutContextKey(current, key));
    const busy = create.isPending || addingTo !== null;
    const contextCount = contextChipKeys(context).length;
    const refLabels = shownRefs.map((ref) => ref.label).filter((label): label is string => Boolean(label));
    const answered = topic ? topic.fields.filter((field) => (fields[field.key] ?? "").trim().length > 0).length : 0;
    const extrasSummary = [
        refLabels.length > 0
            ? refLabels.join("، ")
            : refs.length > 0
              ? t("extras.records", { count: formatNumber(refs.length, locale) })
              : null,
        answered > 0 ? t("extras.answers", { count: formatNumber(answered, locale) }) : null,
        contextCount > 0 ? t("extras.context", { count: formatNumber(contextCount, locale) }) : null,
    ]
        .filter(Boolean)
        .join(" · ");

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
                                <IncidentBanner
                                    incident={incident}
                                    following={subscribe.isPending || unsubscribe.isPending}
                                    onFollow={() => follow(incident.id, incident.subscribed)}
                                    onHide={() => setIncidentHidden(true)}
                                />
                            ) : null}
                        </div>
                    ) : undefined
                }
                main={
                    <>
                        <RecordCard bodyClassName="gap-3">
                            <SegmentedControl
                                aria-label={t("intent.label")}
                                value={intent}
                                onValueChange={(next) => {
                                    setIntent(next);
                                    setTopicOpen(false);
                                }}
                                size="md"
                                className="max-sm:grid max-sm:w-full max-sm:grid-cols-3 sm:self-start"
                            >
                                {SUPPORT_INTENTS.map((option) => (
                                    <SegmentedControlItem key={option} value={option} data-intent={option}>
                                        {t(`intent.${option}`)}
                                    </SegmentedControlItem>
                                ))}
                            </SegmentedControl>

                            <div className="flex min-h-8 items-center justify-between gap-2">
                                <label htmlFor="support-new-body" className="font-semibold text-heading">
                                    {t(`body.${intent}.label`)}
                                </label>
                                {intent === "problem" ? (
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
                                ) : null}
                            </div>

                            <AttachmentDropArea queue={queue} className="rounded-md">
                                <LazySupportEditor
                                    id="support-new-body"
                                    handleRef={editorRef}
                                    value={body}
                                    onChange={setBody}
                                    // oxlint-disable-next-line jsx-a11y/no-autofocus -- describe-first: the page opens to write, so the description takes focus
                                    autoFocus
                                    label={t(`body.${intent}.label`)}
                                    placeholder={t(`body.${intent}.placeholder`)}
                                    onSubmit={() => void submit()}
                                    onFiles={queue.add}
                                    invalid={error !== null && (tooShort || tooLong)}
                                    maxLength={bodyMax}
                                    bugTemplate={t("body.template")}
                                    footer={queue.items.length > 0 ? <AttachmentTray queue={queue} /> : null}
                                    toolbarEnd={
                                        <>
                                            <Button
                                                size="xs"
                                                variant="ghost"
                                                onClick={pickers.chooseFile}
                                                title={t("body.attachHint")}
                                            >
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
                            {pickers.inputs}

                            <div className="flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1 text-meta">
                                {showsTopic ? (
                                    <TopicLine
                                        topic={topic}
                                        guessed={guessed}
                                        open={topicOpen}
                                        onToggle={() => setTopicOpen((current) => !current)}
                                    />
                                ) : null}
                                {savedAt && body.trim().length > 0 ? (
                                    <span className="ms-auto inline-flex items-center gap-1 text-faint">
                                        <Check className="size-3.5" aria-hidden="true" />
                                        {t("footer.draftSaved")}
                                    </span>
                                ) : null}
                            </div>
                            {showsTopic && topicOpen ? (
                                <TopicChips
                                    topics={meta.topics}
                                    value={topicKey}
                                    inferred={inferred}
                                    onChange={(key) => {
                                        setChosenTopic(key);
                                        setTopicOpen(false);
                                    }}
                                />
                            ) : null}

                            {intent === "problem" ? (
                                <EmergencyRow
                                    checked={emergency}
                                    onChange={setEmergency}
                                    incident={activeIncident}
                                    following={subscribe.isPending || unsubscribe.isPending}
                                    onFollow={() => activeIncident && follow(activeIncident.id, activeIncident.subscribed)}
                                />
                            ) : null}

                            <div className="flex flex-col gap-1 border-border-subtle border-t pt-2">
                                <Disclosure label={t("extras.label")} summary={extrasSummary || undefined}>
                                    <div className="flex flex-col gap-4 pt-2 pb-1">
                                        {topic && topic.fields.length > 0 ? (
                                            <TopicFields
                                                topic={topic}
                                                values={fields}
                                                onChange={(key, value) => setFields((current) => ({ ...current, [key]: value }))}
                                                domainHint={shopInfo?.storefrontUrl ? new URL(shopInfo.storefrontUrl).host : null}
                                            />
                                        ) : null}
                                        <LinkedRecordsField
                                            value={shownRefs}
                                            onChange={setRefs}
                                            max={meta.limits.linked_refs_max ?? 10}
                                        />
                                        <ContextChips context={context} onRemove={removeContext} />
                                    </div>
                                </Disclosure>
                                <Disclosure
                                    label={t("more.label")}
                                    summary={[
                                        shared ? t("more.sharedOn") : t("more.sharedOff"),
                                        access ? t("more.accessOn") : t("more.accessOff"),
                                    ].join(" · ")}
                                >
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
                                </Disclosure>
                            </div>
                        </RecordCard>

                        <div className="empty:hidden xl:hidden">{suggestions}</div>
                    </>
                }
                aside={
                    <>
                        <ReplyPromise meta={meta} priority={priority} emergency={isEmergency} />
                        <div className="empty:hidden max-xl:hidden">{suggestions}</div>
                    </>
                }
            />
        </LeaveGuardBoundary>
    );
}

/**
 * «موضوع: پرداخت و درگاه · تغییر»: the guessed or picked topic as one line; «تغییر» opens the chips.
 * With nothing to go on it says the team will sort it, and «انتخاب» opens the same chips.
 */
function TopicLine({
    topic,
    guessed,
    open,
    onToggle,
}: {
    topic: SupportMeta["topics"][number] | null;
    guessed: boolean;
    open: boolean;
    onToggle: () => void;
}) {
    const t = useTranslations("Support.new.topic");
    const locale = useLocale() as Locale;
    return (
        <span className="inline-flex min-w-0 items-center gap-1.5">
            <span className="text-muted-foreground">{t("label")}:</span>
            {topic ? (
                <span className="inline-flex min-w-0 items-center gap-1 font-medium text-foreground">
                    {createElement(topicIcon(topic.icon), {
                        className: "size-3.5 shrink-0 text-muted-foreground",
                        "aria-hidden": true,
                    })}
                    <span className="truncate">{topicName(topic, locale)}</span>
                    {guessed ? (
                        <Sparkles className="size-3 shrink-0 text-link" aria-label={t("guessed")}>
                            <title>{t("guessed")}</title>
                        </Sparkles>
                    ) : null}
                </span>
            ) : (
                <span className="text-muted-foreground">{t("auto")}</span>
            )}
            <span aria-hidden="true" className="text-faint">
                ·
            </span>
            <button
                type="button"
                onClick={onToggle}
                aria-expanded={open}
                className="rounded-sm text-link outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            >
                {open ? t("close") : topic ? t("change") : t("pick")}
            </button>
        </span>
    );
}

/**
 * The one honest emergency path (problem intent only): a fact, not a speed choice, and no times.
 * On, it says what it does; when an incident is already running, it offers following that instead.
 */
function EmergencyRow({
    checked,
    onChange,
    incident,
    following,
    onFollow,
}: {
    checked: boolean;
    onChange: (next: boolean) => void;
    incident: SupportMeta["incidents"][number] | null;
    following: boolean;
    onFollow: () => void;
}) {
    const t = useTranslations("Support.new.emergency");
    return (
        <div className="flex flex-col gap-2">
            <SettingRow
                htmlFor="support-new-emergency"
                control={
                    <Checkbox id="support-new-emergency" checked={checked} onCheckedChange={(next) => onChange(next === true)} />
                }
                label={<span className="font-normal">{t("label")}</span>}
            />
            {checked ? (
                <p className="flex items-start gap-1.5 ps-7 text-meta text-warning">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    {t("confirm")}
                </p>
            ) : null}
            {checked && incident ? (
                <div className="ms-7 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md bg-inset px-3 py-2 text-meta">
                    <span className="min-w-0 flex-1">{t("incident", { title: incident.title })}</span>
                    <FollowButton
                        subscribed={incident.subscribed}
                        pending={following}
                        onClick={onFollow}
                        label={t("follow")}
                        subscribedLabel={t("subscribed")}
                        unfollowLabel={t("unfollow")}
                    />
                </div>
            ) : null}
        </div>
    );
}

/**
 * Follow / unfollow an incident in one button. Once following it reads «✓ خبرتان می‌کنیم»; hover or
 * focus turns it into «لغو پیگیری» (the GitHub "Following → Unfollow" pattern), and a click stops it.
 */
function FollowButton({
    subscribed,
    pending,
    onClick,
    label,
    subscribedLabel,
    unfollowLabel,
}: {
    subscribed: boolean;
    pending: boolean;
    onClick: () => void;
    label: string;
    subscribedLabel: string;
    unfollowLabel: string;
}) {
    if (!subscribed) {
        return (
            <Button size="xs" variant="outline" disabled={pending} onClick={onClick}>
                {label}
            </Button>
        );
    }
    return (
        <Button
            size="xs"
            variant="ghost"
            disabled={pending}
            onClick={onClick}
            aria-label={unfollowLabel}
            title={unfollowLabel}
            className="group/follow hover:text-danger focus-visible:text-danger"
        >
            <span className="inline-flex items-center gap-1 group-hover/follow:hidden group-focus-visible/follow:hidden">
                <Check className="size-3.5" aria-hidden="true" />
                {subscribedLabel}
            </span>
            <span className="hidden items-center gap-1 group-hover/follow:inline-flex group-focus-visible/follow:inline-flex">
                <X className="size-3.5" aria-hidden="true" />
                {unfollowLabel}
            </span>
        </Button>
    );
}

/** An active incident as one line; «جزئیات» shows its latest update, «خبرم کنید» follows it. */
function IncidentBanner({
    incident,
    following,
    onFollow,
    onHide,
}: {
    incident: SupportMeta["incidents"][number];
    following: boolean;
    onFollow: () => void;
    onHide: () => void;
}) {
    const t = useTranslations("Support.new.incident");
    const [open, setOpen] = useState(false);
    const update = incident.latest_update?.body ?? incident.body;
    return (
        <div className="flex flex-col gap-1.5">
            <RecordBanner
                tone="warning"
                action={
                    <span className="flex items-center gap-1">
                        {update ? (
                            <Button size="xs" variant="ghost" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
                                {open ? t("hideDetails") : t("details")}
                            </Button>
                        ) : null}
                        <FollowButton
                            subscribed={incident.subscribed}
                            pending={following}
                            onClick={onFollow}
                            label={t("follow")}
                            subscribedLabel={t("subscribed")}
                            unfollowLabel={t("unfollow")}
                        />
                        <IconButton
                            size="xs"
                            variant="ghost"
                            aria-label={t("somethingElse")}
                            title={t("somethingElse")}
                            onClick={onHide}
                        >
                            <X className="size-3.5" aria-hidden="true" />
                        </IconButton>
                    </span>
                }
            >
                <span className="line-clamp-2 sm:block sm:truncate">
                    {incident.title}
                    <span className="text-muted-foreground"> · {t(`status.${incident.status}` as never)}</span>
                </span>
            </RecordBanner>
            {open && update ? <p className="px-3 text-meta text-muted-foreground">{update}</p> : null}
        </div>
    );
}

/**
 * One reply-by promise for the whole ticket, from the priority the API will give it (the topic's
 * default, or urgent for the emergency): when we reply, how long that usually takes, whether we are
 * open now, and the full hours behind «ساعت پاسخ‌گویی».
 */
function ReplyPromise({
    meta,
    priority,
    emergency,
}: {
    meta: SupportMeta;
    priority: keyof typeof PRIORITY_IMPACT;
    emergency: boolean;
}) {
    const t = useTranslations("Support.new.promise");
    const hoursT = useTranslations("Support.common.hours");
    const moment = useMomentText();
    const duration = useDurationText();
    const card = meta.impacts.find((item) => item.impact === PRIORITY_IMPACT[priority]) ?? null;
    const offHours = !meta.hours.open_now && priority !== "urgent";
    const replyBy = card?.expected_first_reply_at ?? null;
    const when =
        offHours && meta.hours.next_open_at
            ? t("back", { when: moment(meta.hours.next_open_at) })
            : replyBy
              ? t("until", { when: moment(replyBy) })
              : t("soon");
    const minutes = card?.typical_first_response_minutes ?? card?.first_response_minutes ?? null;
    return (
        <RecordCard bodyClassName="gap-2">
            <div className="flex items-start gap-3">
                <span
                    className={cn(
                        "grid size-9 shrink-0 place-items-center rounded-full",
                        emergency ? "bg-warning-subtle text-warning" : "bg-inset text-muted-foreground",
                    )}
                >
                    <Clock className="size-4" aria-hidden="true" />
                </span>
                <div className="flex min-w-0 flex-col gap-1">
                    <p aria-live="polite" className="font-semibold text-heading leading-6">
                        {emergency ? t("emergency") : when}
                    </p>
                    <p className="text-meta text-muted-foreground">
                        {emergency
                            ? t("emergencyHint")
                            : minutes !== null
                              ? t("typical", { duration: duration(minutes, card?.clock ?? null) })
                              : null}
                    </p>
                    <p className="flex items-center gap-1.5 text-meta text-muted-foreground">
                        <span
                            aria-hidden="true"
                            className={cn("size-1.5 rounded-full", meta.hours.open_now ? "bg-success-dot" : "bg-control")}
                        />
                        {meta.hours.open_now ? hoursT("openNow") : hoursT("closedNow")}
                        <span aria-hidden="true">·</span>
                        <Popover>
                            <PopoverTrigger className="rounded-sm text-link outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring">
                                {hoursT("title")}
                            </PopoverTrigger>
                            <PopoverContent side="bottom" align="start" className="w-72 p-0">
                                <HoursCard hours={meta.hours} className="bg-transparent" />
                            </PopoverContent>
                        </Popover>
                    </p>
                </div>
            </div>
        </RecordCard>
    );
}

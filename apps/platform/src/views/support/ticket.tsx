"use client";

import { RadioCard, RadioGroup } from "@raayti/panel-kit";
import { glideIntoView } from "@raayti/panel-kit/glide";
import { useTabTitle } from "@raayti/panel-kit/tab";
import type { Locale } from "@raayti/shared/i18n";
import { titleParts, titleValue } from "@raayti/shared/tab";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Page } from "#/components/Panel";
import {
    LightBody,
    localizedName,
    NameAvatar,
    PresenceDots,
    PriorityGlyph,
    SlaChip,
    SupportStatusPill,
    SupportSubnav,
    ticketNumber,
    useMinuteClock,
} from "#/components/support/SupportParts";
import { Badge } from "#/components/ui/badge";
import { Button, IconButton } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { EmptyState } from "#/components/ui/empty-state";
import { Input } from "#/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Skeleton } from "#/components/ui/skeleton";
import { toast } from "#/components/ui/toast";
import {
    ArrowStart,
    Check,
    Download,
    Eye,
    GitMerge,
    Moon,
    MoreHorizontal,
    Paperclip,
    StickyNote,
    TriangleAlert,
    X,
} from "#/icons";
import { serverMessage } from "#/lib/errors";
import { formatBytes, formatDateTime, formatNumber, formatRelativeTime } from "#/lib/format";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { isEditableTarget } from "#/lib/keyboard";
import {
    SUPPORT_PRIORITIES,
    SUPPORT_SETTABLE_STATUSES,
    supportAttachmentHref,
    useMergeSupportTicket,
    useSupportCategories,
    useSupportFeatures,
    useSupportIncidents,
    useSupportOperators,
    useSupportPresence,
    useSupportTeams,
    useSupportTicket,
    useSupportTickets,
    useUpdateSupportTicket,
} from "#/lib/queries/support";
import { useFlushOnUnmount, useSettleMutation } from "#/lib/queries/use-settle-mutation";
import { routes } from "#/lib/routes";
import { buildTimeline, isOpenStatus, type SnoozeOption, snoozeUntil, splitList, ticketKeyAction } from "#/lib/support";
import type { SupportEvent, SupportMessage, SupportTicket } from "#/lib/types";
import { cn } from "#/lib/utils";

import { type ComposerHandle, TicketComposer } from "./ticket-composer";
import { TicketSidebar } from "./ticket-sidebar";

type SupportT = ReturnType<typeof useTranslations<"Support">>;

const NONE = "__none";

/**
 * Console → Support → one ticket (`docs/support.md` §3), three columns: the ticket's fields at the
 * inline start (status, priority, topic, team, assignee, tags, snooze, incident and feature links),
 * the timeline with the composer under it in the middle, and the shop context at the inline end.
 *
 * Every field select is settle-then-persist and sends the ticket's `version`; a same-value write is
 * a server no-op and a 409 refetches the field. The page polls every 5 s and beats presence every
 * 15 s (`typing` while the composer changes), so «مریم در حال نوشتن است» shows to everyone else.
 * Shortcuts (on `event.code`): R reply, N note, A assign, E solve, S snooze, L tags, P priority.
 */
export function SupportTicketView({ id, selfId }: { id: number; selfId: number }) {
    const t = useTranslations("Support");
    const tc = useTranslations("Common");
    const locale = useLocale();
    const ticket = useSupportTicket(id);
    const composerRef = useRef<ComposerHandle | null>(null);
    const typingAt = useRef(0);
    const typingIn = useRef<"public" | "internal">("public");
    const tTab = useTranslations("Tab.live");
    const opened = ticket.data;
    useTabTitle(
        opened
            ? titleParts(
                  tTab("ticket", { number: ticketNumber(opened.number, locale) }),
                  titleValue(opened.subject, locale as Locale),
              )
            : null,
    );
    const presence = useSupportPresence(id);
    const beat = presence.mutate;
    const update = useUpdateSupportTicket(id);
    const [snoozeOpen, setSnoozeOpen] = useState(false);
    const [mergeOpen, setMergeOpen] = useState(false);
    const now = useMinuteClock();

    /**
     * The presence heartbeat: every 15 s, `typing` if the composer changed in the last 6 s, with the
     * mode it was typed in (an internal note never reaches the shop as typing).
     */
    useEffect(() => {
        const send = () =>
            beat({
                state: Date.now() - typingAt.current < 6_000 ? "typing" : "viewing",
                visibility: typingIn.current,
            });
        send();
        const handle = window.setInterval(send, 15_000);
        return () => window.clearInterval(handle);
    }, [beat]);
    const onTyping = useCallback(
        (visibility: "public" | "internal") => {
            const first = Date.now() - typingAt.current > 6_000 || typingIn.current !== visibility;
            typingAt.current = Date.now();
            typingIn.current = visibility;
            if (first) beat({ state: "typing", visibility });
        },
        [beat],
    );
    const onSent = useCallback(() => {
        typingAt.current = 0;
        beat({ state: "viewing", visibility: typingIn.current });
    }, [beat]);

    const data = ticket.data;
    const solve = useCallback(() => {
        if (!data || data.status === "solved" || data.status === "closed") return;
        update.mutate({ version: data.version, status: "solved" });
    }, [data, update]);

    useEffect(() => {
        function onKey(event: KeyboardEvent) {
            if (isEditableTarget(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
            const action = ticketKeyAction(event.code);
            if (action === null) return;
            event.preventDefault();
            if (action === "reply") composerRef.current?.focus("public");
            else if (action === "note") composerRef.current?.focus("internal");
            else if (action === "solve") solve();
            else if (action === "snooze") setSnoozeOpen(true);
            else if (action === "tags") document.querySelector<HTMLElement>("[data-hotkey=tags]")?.focus();
            else document.querySelector<HTMLElement>(`[data-hotkey=${action}]`)?.click();
        }
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [solve]);

    if (ticket.isPending) {
        return (
            <Page>
                <Skeleton className="h-10 w-2/3" />
                <div className="grid gap-4 xl:grid-cols-[15rem_minmax(0,1fr)_20rem]">
                    <Skeleton className="h-96" />
                    <Skeleton className="h-96" />
                    <Skeleton className="h-96" />
                </div>
            </Page>
        );
    }
    if (!data) {
        return (
            <Page>
                <EmptyState
                    icon={TriangleAlert}
                    title={ticket.error ? t("ticket.notFound") : tc("errorTitle")}
                    action={
                        <Button variant="outline" render={<Link href={routes.support.inbox.generate()} />}>
                            {t("ticket.back")}
                        </Button>
                    }
                />
            </Page>
        );
    }

    const others = data.presence.filter((p) => p.platform_user_id !== selfId);
    const typing = others.find((p) => p.state === "typing");

    return (
        <Page>
            <SupportSubnav />
            <header className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-1.5">
                    <Link
                        href={routes.support.inbox.generate()}
                        className="inline-flex w-fit items-center gap-1 text-muted-foreground text-xs hover:text-foreground"
                    >
                        <ArrowStart className="size-3.5" aria-hidden="true" />
                        {t("ticket.back")}
                    </Link>
                    <h1 className="flex flex-wrap items-center gap-2 font-semibold text-xl leading-tight">
                        <bdi dir="ltr" className="font-mono text-muted-foreground">
                            #{ticketNumber(data.number, locale)}
                        </bdi>
                        <bdi dir="auto">{data.subject}</bdi>
                    </h1>
                    <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
                        <SupportStatusPill status={data.status} />
                        <PriorityGlyph priority={data.priority} showLabel />
                        <SlaChip sla={data.sla} now={now} />
                        {data.escalated ? (
                            <Badge variant="secondary" tone="danger">
                                {t("inbox.escalated")}
                            </Badge>
                        ) : null}
                        {data.spam ? (
                            <Badge variant="secondary" tone="warning">
                                {t("ticket.spam")}
                            </Badge>
                        ) : null}
                        <span>{t("ticket.channel", { channel: t(`channel.${data.channel}` as never) })}</span>
                        <span title={formatDateTime(data.created_at, locale)}>
                            {t("ticket.opened", { when: formatRelativeTime(data.created_at, locale) })}
                        </span>
                        <PresenceDots presence={data.presence} selfId={selfId} />
                    </div>
                </div>
                <div className="flex items-center gap-2">
                    <Button
                        variant="outline"
                        size="sm"
                        disabled={!isOpenStatus(data.status) || update.isPending}
                        onClick={solve}
                        title={t("ticket.solveHint")}
                    >
                        <Check className="size-4" aria-hidden="true" />
                        {t("ticket.solve")}
                        <kbd className="font-mono text-[10px] text-muted-foreground">E</kbd>
                    </Button>
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            render={
                                <IconButton variant="ghost" aria-label={t("ticket.more")}>
                                    <MoreHorizontal className="size-4" aria-hidden="true" />
                                </IconButton>
                            }
                        />
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => setSnoozeOpen(true)}>
                                <Moon className="size-4" aria-hidden="true" />
                                {t("ticket.snooze")}
                            </DropdownMenuItem>
                            <DropdownMenuItem disabled={data.status === "closed"} onClick={() => setMergeOpen(true)}>
                                <GitMerge className="size-4" aria-hidden="true" />
                                {t("ticket.merge")}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                                variant={data.spam ? "default" : "danger"}
                                onClick={() => update.mutate({ version: data.version, spam: !data.spam })}
                            >
                                {t(data.spam ? "ticket.notSpam" : "ticket.markSpam")}
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </header>

            {data.merged_into ? (
                <p className="rounded-md border border-info-border bg-info-subtle px-3 py-2 text-info text-sm">
                    {t("ticket.mergedInto")}{" "}
                    <Link href={routes.support.ticket.generate({ id: data.merged_into.id })} className="font-medium underline">
                        #{ticketNumber(data.merged_into.number, locale)}
                    </Link>
                </p>
            ) : null}

            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_19rem] xl:grid-cols-[14rem_minmax(0,1fr)_20rem]">
                <aside className="flex flex-col gap-3 lg:col-span-2 xl:col-span-1" aria-label={t("ticket.fields")}>
                    <TicketFields ticket={data} t={t} locale={locale} />
                </aside>

                <div className="order-first flex min-w-0 flex-col gap-3 xl:order-none">
                    <Timeline ticket={data} t={t} locale={locale} />
                    {data.member_typing ? (
                        <output className="block text-muted-foreground text-xs">
                            {t("ticket.memberTyping", { name: data.member_typing.name ?? t("ticket.member") })}
                        </output>
                    ) : null}
                    {others.length > 0 ? (
                        <output
                            className={cn(
                                "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs",
                                typing ? "bg-danger-subtle text-danger" : "bg-warning-subtle text-warning",
                            )}
                        >
                            <Eye className="size-3.5" aria-hidden="true" />
                            {typing
                                ? t("ticket.collisionTyping", { name: typing.name ?? "—" })
                                : t("ticket.collisionViewing", { names: others.map((p) => p.name ?? "—").join("، ") })}
                        </output>
                    ) : null}
                    <TicketComposer ticket={data} onTyping={onTyping} onSent={onSent} handleRef={composerRef} />
                </div>

                <aside className="min-w-0" aria-label={t("side.label")}>
                    <TicketSidebar ticket={data} />
                </aside>
            </div>

            <SnoozeDialog
                open={snoozeOpen}
                onOpenChange={setSnoozeOpen}
                snoozedUntil={data.snoozed_until}
                onPick={(until) => {
                    update.mutate({ version: data.version, snoozed_until: until });
                    setSnoozeOpen(false);
                }}
                t={t}
                locale={locale}
            />
            <MergeDialog open={mergeOpen} onOpenChange={setMergeOpen} ticket={data} t={t} locale={locale} />
        </Page>
    );
}

/** One header field: a settle-then-persist select (`useSettleMutation`), flushed if the page unmounts. */
function SettleField({
    label,
    value,
    options,
    onCommit,
    hotkey,
}: {
    label: string;
    value: string;
    options: { value: string; label: string }[];
    onCommit: (value: string) => Promise<unknown>;
    hotkey?: string;
}) {
    const settle = useSettleMutation({ committedValue: value, mutate: onCommit });
    useFlushOnUnmount(settle.isDebouncing, settle.flush);
    return (
        <div className="flex flex-col gap-1">
            <span className="text-muted-foreground text-xs">{label}</span>
            <Select value={settle.pending} onValueChange={(next) => settle.setPending(String(next))} items={options}>
                <SelectTrigger
                    className="h-8 w-full"
                    loading={settle.isSaving}
                    aria-busy={settle.isSaving}
                    aria-label={label}
                    data-hotkey={hotkey}
                >
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {options.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                            {option.label}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
    );
}

/**
 * The ticket's fields. Each write carries the version the page last read (kept in a ref so a
 * settle that fires after a poll still sends the newest one).
 */
function TicketFields({ ticket, t, locale }: { ticket: SupportTicket; t: SupportT; locale: string }) {
    const update = useUpdateSupportTicket(ticket.id);
    const categories = useSupportCategories();
    const teams = useSupportTeams();
    const operators = useSupportOperators();
    const incidents = useSupportIncidents();
    const features = useSupportFeatures();
    const version = useRef(ticket.version);
    useEffect(() => {
        version.current = ticket.version;
    }, [ticket.version]);
    const write = (patch: Record<string, unknown>) => update.mutateAsync({ version: version.current, ...patch });
    const [tag, setTag] = useState("");
    const statusOptions = useMemo(() => {
        const settable: string[] = [...SUPPORT_SETTABLE_STATUSES];
        const all = settable.includes(ticket.status) ? settable : [ticket.status, ...settable];
        return all.map((s) => ({ value: s, label: t(`status.${s}` as never) }));
    }, [ticket.status, t]);
    const activeIncidents = (incidents.data ?? []).filter((i) => i.status !== "resolved" || i.id === ticket.incident?.id);
    const showFeature = ticket.category_key === "feature" || ticket.feature_request !== null;

    return (
        <div className="mission-panel flex flex-col gap-3 p-3">
            <SettleField
                label={t("field.status")}
                value={ticket.status}
                options={statusOptions}
                onCommit={(status) => (status === "new" || status === "closed" ? Promise.resolve() : write({ status }))}
            />
            <SettleField
                label={t("field.priority")}
                value={ticket.priority}
                hotkey="priority"
                options={SUPPORT_PRIORITIES.map((p) => ({ value: p, label: t(`priority.${p}`) }))}
                onCommit={(priority) => write({ priority })}
            />
            <SettleField
                label={t("field.topic")}
                value={ticket.category_key}
                options={(
                    categories.data ?? [{ key: ticket.category_key, name: { fa: ticket.category_key, en: ticket.category_key } }]
                ).map((c) => ({ value: c.key, label: localizedName(c.name, locale, c.key) }))}
                onCommit={(category_key) => write({ category_key })}
            />
            <SettleField
                label={t("field.team")}
                value={ticket.team_key ?? NONE}
                options={[
                    { value: NONE, label: t("field.noTeam") },
                    ...(teams.data ?? []).map((team) => ({ value: team.key, label: localizedName(team.name, locale, team.key) })),
                ]}
                onCommit={(team) => write({ team_key: team === NONE ? null : team })}
            />
            <div className="flex flex-col gap-1">
                <SettleField
                    label={t("field.assignee")}
                    value={ticket.assignee ? String(ticket.assignee.id) : NONE}
                    hotkey="assign"
                    options={[
                        { value: NONE, label: t("inbox.unassigned") },
                        ...(operators.data ?? []).map((op) => ({
                            value: String(op.id),
                            label: op.away ? t("field.awayName", { name: op.name }) : op.name,
                        })),
                        ...(ticket.assignee && !(operators.data ?? []).some((op) => op.id === ticket.assignee?.id)
                            ? [{ value: String(ticket.assignee.id), label: ticket.assignee.name }]
                            : []),
                    ]}
                    onCommit={(value) => write({ assignee_id: value === NONE ? null : Number(value) })}
                />
            </div>

            <div className="flex flex-col gap-1">
                <span className="text-muted-foreground text-xs">{t("field.tags")}</span>
                <div className="flex flex-wrap gap-1">
                    {ticket.tags.map((value) => (
                        <span
                            key={value}
                            className="inline-flex items-center gap-1 rounded-sm bg-secondary px-1.5 py-0.5 text-xs"
                        >
                            <bdi dir="auto">{value}</bdi>
                            <button
                                type="button"
                                aria-label={t("field.removeTag", { tag: value })}
                                onClick={() => void write({ tags: ticket.tags.filter((x) => x !== value) })}
                                className="text-muted-foreground hover:text-foreground"
                            >
                                <X className="size-3" aria-hidden="true" />
                            </button>
                        </span>
                    ))}
                </div>
                <Input
                    data-hotkey="tags"
                    value={tag}
                    onChange={(e) => setTag(e.target.value)}
                    onKeyDown={(event) => {
                        if (event.key !== "Enter") return;
                        event.preventDefault();
                        const add = splitList(tag).filter((x) => !ticket.tags.includes(x));
                        if (add.length > 0) void write({ tags: [...ticket.tags, ...add] });
                        setTag("");
                    }}
                    placeholder={t("field.addTag")}
                    aria-label={t("field.addTag")}
                    className="h-7 text-xs"
                />
            </div>

            <SettleField
                label={t("field.incident")}
                value={ticket.incident ? String(ticket.incident.id) : NONE}
                options={[
                    { value: NONE, label: t("field.noIncident") },
                    ...activeIncidents.map((i) => ({ value: String(i.id), label: i.title })),
                    ...(ticket.incident && !activeIncidents.some((i) => i.id === ticket.incident?.id)
                        ? [{ value: String(ticket.incident.id), label: ticket.incident.title }]
                        : []),
                ]}
                onCommit={(value) => write({ incident_id: value === NONE ? null : Number(value) })}
            />
            {showFeature ? (
                <SettleField
                    label={t("field.feature")}
                    value={ticket.feature_request ? String(ticket.feature_request.id) : NONE}
                    options={[
                        { value: NONE, label: t("field.noFeature") },
                        ...(features.data ?? []).map((f) => ({
                            value: String(f.id),
                            label: t("field.featureVotes", { title: f.title, n: formatNumber(f.votes_count, locale) }),
                        })),
                    ]}
                    onCommit={(value) => write({ feature_request_id: value === NONE ? null : Number(value) })}
                />
            ) : null}

            <dl className="flex flex-col gap-1.5 border-border-subtle border-t pt-3 text-xs">
                <div className="flex items-center gap-2.5 pb-1.5">
                    <NameAvatar name={ticket.requester?.name} src={ticket.requester?.avatar_url} className="size-8 text-[11px]" />
                    <div className="flex min-w-0 flex-col">
                        <dt className="text-muted-foreground">{t("field.requester")}</dt>
                        <dd className="flex min-w-0 items-center gap-1.5">
                            <bdi dir="auto" className="truncate font-medium text-foreground text-sm">
                                {ticket.requester?.name ?? "—"}
                            </bdi>
                            {ticket.requester?.role ? (
                                <span className="inline-flex h-[18px] shrink-0 items-center rounded bg-secondary px-1.5 text-[11px] text-muted-foreground">
                                    {t(`role.${ticket.requester.role}` as never)}
                                </span>
                            ) : null}
                        </dd>
                    </div>
                </div>
                {ticket.impact === "shop_down" ? (
                    <Fact label={t("field.impact")}>
                        <span className="font-medium text-danger">{t("inbox.emergency")}</span>
                    </Fact>
                ) : null}
                <Fact label={t("field.firstDue")}>{formatDateTime(ticket.first_response_due_at, locale)}</Fact>
                <Fact label={t("field.resolutionDue")}>{formatDateTime(ticket.resolution_due_at, locale)}</Fact>
                {ticket.snoozed_until ? (
                    <Fact label={t("field.snoozedUntil")}>{formatDateTime(ticket.snoozed_until, locale)}</Fact>
                ) : null}
                {ticket.access_granted_until ? (
                    <Fact label={t("field.accessUntil")}>{formatDateTime(ticket.access_granted_until, locale)}</Fact>
                ) : null}
                {ticket.reopened_count > 0 ? (
                    <Fact label={t("field.reopened")}>{formatNumber(ticket.reopened_count, locale)}</Fact>
                ) : null}
                {ticket.csat.score !== null ? (
                    <Fact label={t("field.csat")}>
                        {t(ticket.csat.score >= 3 ? "csat.great" : ticket.csat.score === 2 ? "csat.okay" : "csat.unhappy")}
                    </Fact>
                ) : null}
                {ticket.followup_of ? (
                    <Fact label={t("field.followupOf")}>
                        <Link
                            href={routes.support.ticket.generate({ id: ticket.followup_of.id })}
                            className="text-link hover:underline"
                        >
                            #{ticketNumber(ticket.followup_of.number, locale)}
                        </Link>
                    </Fact>
                ) : null}
                {ticket.merged_from.length > 0 ? (
                    <Fact label={t("field.mergedFrom")}>
                        {ticket.merged_from.map((m) => `#${ticketNumber(m.number, locale)}`).join("، ")}
                    </Fact>
                ) : null}
                <Fact label={t("field.shared")}>{t(ticket.shared_with_shop ? "common.yes" : "common.no")}</Fact>
            </dl>
        </div>
    );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex items-baseline justify-between gap-2">
            <dt className="shrink-0 text-muted-foreground">{label}</dt>
            <dd className="min-w-0 text-end [overflow-wrap:anywhere]">{children}</dd>
        </div>
    );
}

/**
 * Messages, notes and events as one support-desk timeline, the same shape as the shop's thread:
 * every message in one column with its author's face at the inline start. Our replies (operators,
 * public) sit on the soft violet surface, the shop's on a neutral one, internal notes on amber with
 * «یادداشت داخلی». Consecutive messages from one author within ten minutes share a header, and days
 * are marked. Under the newest operator reply the shop's read receipts show («دیده شد: …»).
 */
function Timeline({ ticket, t, locale }: { ticket: SupportTicket; t: SupportT; locale: string }) {
    const items = buildTimeline(ticket.messages, ticket.events);
    const lastOperatorPublic = [...ticket.messages]
        .reverse()
        .find((m) => m.author_kind === "operator" && m.visibility === "public");
    const readers = lastOperatorPublic
        ? ticket.participants.filter((p) => p.last_read_message_id !== null && p.last_read_message_id >= lastOperatorPublic.id)
        : [];
    const endRef = useRef<HTMLDivElement>(null);
    const count = items.length;
    useEffect(() => {
        if (count > 0 && endRef.current !== null) glideIntoView(endRef.current, { block: "nearest" });
    }, [count]);
    const [now] = useState(() => new Date());
    const rows: ReactNode[] = [];
    let day: string | null = null;
    let previous: { key: string; at: number } | null = null;
    for (const item of items) {
        const date = new Date(item.at);
        const thisDay = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
        if (thisDay !== day) {
            day = thisDay;
            previous = null;
            rows.push(<DaySeparator key={`d${thisDay}`} at={item.at} now={now} locale={locale} />);
        }
        if (item.kind === "event") {
            previous = null;
            rows.push(
                <li key={item.id} className="py-1.5">
                    <EventLine event={item.event} t={t} locale={locale} />
                </li>,
            );
            continue;
        }
        const message = item.message;
        const key = `${message.author_kind}:${message.visibility}:${message.member?.user_id ?? message.agent?.id ?? "s"}`;
        const continued = previous !== null && previous.key === key && item.at - previous.at <= 10 * 60_000;
        previous = { key, at: item.at };
        rows.push(
            <li key={item.id} className={continued ? "pt-1" : "pt-3"}>
                <MessageCard message={message} t={t} locale={locale} continued={continued} />
                {message.id === lastOperatorPublic?.id && readers.length > 0 ? (
                    <p className="mt-1 flex items-center gap-1 ps-11 text-muted-foreground text-xs">
                        <Check className="size-3" aria-hidden="true" />
                        {t("ticket.seenBy", { names: readers.map((r) => r.name ?? "—").join("، ") })}
                    </p>
                ) : null}
            </li>,
        );
    }
    return (
        <ol className="flex flex-col" aria-label={t("ticket.timeline")}>
            {rows}
            <div ref={endRef} />
        </ol>
    );
}

/** «امروز», «دیروز», else the weekday and date. */
function DaySeparator({ at, now, locale }: { at: number; now: Date; locale: string }) {
    const target = new Date(at);
    const days = Math.round(
        (Date.UTC(target.getFullYear(), target.getMonth(), target.getDate()) -
            Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) /
            86_400_000,
    );
    const tag = locale === "fa" ? "fa-IR" : "en-US";
    const label =
        Math.abs(days) <= 1
            ? new Intl.RelativeTimeFormat(tag, { numeric: "auto" }).format(days, "day")
            : new Intl.DateTimeFormat(locale === "fa" ? "fa-IR-u-ca-persian" : "en-US", {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
              }).format(target);
    return (
        <li className="flex items-center gap-3 pt-4 pb-1 first:pt-0">
            <span aria-hidden="true" className="h-px flex-1 bg-border-subtle" />
            <span className="rounded-full border border-border-subtle px-2.5 py-0.5 font-medium text-[11px] text-muted-foreground">
                {label}
            </span>
            <span aria-hidden="true" className="h-px flex-1 bg-border-subtle" />
        </li>
    );
}

function MessageCard({
    message,
    t,
    locale,
    continued,
}: {
    message: SupportMessage;
    t: SupportT;
    locale: string;
    continued: boolean;
}) {
    const internal = message.visibility === "internal";
    const member = message.author_kind === "member";
    const system = message.author_kind === "system";
    const name = member
        ? (message.member?.name ?? t("ticket.member"))
        : system
          ? t("ticket.system")
          : (message.agent?.name ?? "—");
    const surface = internal
        ? "border border-warning-border bg-warning-subtle"
        : member
          ? "bg-inset"
          : system
            ? "border border-border-subtle border-dashed text-muted-foreground"
            : "border border-selected-border bg-accent-subtle";
    return (
        <article className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3">
            <div className="pt-0.5">
                {continued ? null : (
                    <NameAvatar
                        name={name}
                        src={member ? message.member?.avatar_url : message.agent?.avatar_url}
                        className="size-8 text-[11px]"
                    />
                )}
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
                {continued ? null : (
                    <header className="flex min-h-6 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <bdi dir="auto" className="font-semibold text-foreground text-sm">
                            {name}
                        </bdi>
                        {member && message.member?.role ? (
                            <span className="inline-flex h-[18px] items-center rounded bg-secondary px-1.5 text-[11px] text-muted-foreground">
                                {t(`role.${message.member.role}` as never)}
                            </span>
                        ) : null}
                        {!member && !system && !internal ? (
                            <span className="inline-flex h-[18px] items-center rounded bg-accent-subtle px-1.5 font-medium text-[11px] text-accent-subtle-foreground">
                                {t("ticket.raaytiTeam")}
                            </span>
                        ) : null}
                        {internal ? (
                            <span className="inline-flex items-center gap-1 font-medium text-warning">
                                <StickyNote className="size-3.5" aria-hidden="true" />
                                {t("ticket.internalNote")}
                            </span>
                        ) : null}
                        {message.merged_from_number ? (
                            <span className="text-muted-foreground">
                                {t("ticket.fromMerged", { n: ticketNumber(message.merged_from_number, locale) })}
                            </span>
                        ) : null}
                        {message.source === "mcp" ? <span className="text-info">{t("ticket.viaAssistant")}</span> : null}
                        <time
                            className="text-muted-foreground tabular-nums"
                            dateTime={message.created_at ?? undefined}
                            title={formatDateTime(message.created_at, locale)}
                        >
                            {formatRelativeTime(message.created_at, locale)}
                        </time>
                    </header>
                )}
                {message.body.trim() ? (
                    <div
                        className={cn("w-fit min-w-0 max-w-[min(72ch,100%)] rounded-lg px-3.5 py-2.5", surface)}
                        title={continued ? formatDateTime(message.created_at, locale) : undefined}
                    >
                        <LightBody source={message.body} />
                    </div>
                ) : null}
                {message.attachments.length > 0 ? (
                    <ul className="flex flex-wrap gap-2">
                        {message.attachments.map((file) => (
                            <li key={file.id}>
                                <a
                                    href={supportAttachmentHref(file.id)}
                                    className="flex h-11 max-w-72 items-center gap-2 rounded-md border border-border bg-card ps-2 pe-3 text-xs hover:bg-accent"
                                >
                                    <span className="grid size-7 shrink-0 place-items-center rounded bg-inset text-muted-foreground">
                                        <Paperclip className="size-3.5" aria-hidden="true" />
                                    </span>
                                    <span className="flex min-w-0 flex-col">
                                        <bdi dir="auto" className="truncate">
                                            {file.filename}
                                        </bdi>
                                        <span className="text-[11px] text-muted-foreground">
                                            {formatBytes(file.size, locale)}
                                        </span>
                                    </span>
                                    <Download className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                                </a>
                            </li>
                        ))}
                    </ul>
                ) : null}
            </div>
        </article>
    );
}

/** A quiet event line: who did what («مریم اولویت را به فوری تغییر داد»), internal events marked. */
function EventLine({ event, t, locale }: { event: SupportEvent; t: SupportT; locale: string }) {
    const actor = event.actor_name ?? t(event.actor_kind === "system" ? "ticket.system" : "ticket.someone");
    return (
        <p className="flex items-center justify-center gap-2 text-center text-muted-foreground text-xs">
            <span className="h-px flex-1 bg-border-subtle" aria-hidden="true" />
            <span className="max-w-[80%]">
                {eventText(event, actor, t)}
                {event.internal ? <span className="ms-1 text-faint">({t("ticket.internalEvent")})</span> : null}
                <span className="ms-2 text-faint" title={formatDateTime(event.created_at, locale)}>
                    {formatRelativeTime(event.created_at, locale)}
                </span>
            </span>
            <span className="h-px flex-1 bg-border-subtle" aria-hidden="true" />
        </p>
    );
}

function eventText(event: SupportEvent, actor: string, t: SupportT): string {
    const to = typeof event.to === "string" ? event.to : null;
    switch (event.kind) {
        case "status":
            return to ? t("event.status", { actor, to: t(`status.${to}` as never) }) : t("event.generic", { actor });
        case "priority":
            return to ? t("event.priority", { actor, to: t(`priority.${to}` as never) }) : t("event.generic", { actor });
        case "incident_linked":
            return t("event.incident_linked", { actor, title: String(event.payload.title ?? "") });
        default:
            return t.has(`event.${event.kind}` as never)
                ? (t as (key: string, values: object) => string)(`event.${event.kind}`, { actor })
                : t("event.generic", { actor });
    }
}

const SNOOZE_OPTIONS: SnoozeOption[] = ["1h", "4h", "tomorrow", "saturday"];

function SnoozeDialog({
    open,
    onOpenChange,
    snoozedUntil,
    onPick,
    t,
    locale,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    snoozedUntil: string | null;
    onPick: (until: string | null) => void;
    t: SupportT;
    locale: string;
}) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange} title={t("snooze.title")} description={t("snooze.body")} size="sm">
            <div className="flex flex-col gap-2">
                {SNOOZE_OPTIONS.map((option) => {
                    const until = snoozeUntil(option);
                    return (
                        <Button key={option} variant="outline" className="justify-between" onClick={() => onPick(until)}>
                            <span>{t(`snooze.${option}`)}</span>
                            <span className="text-muted-foreground text-xs">{formatDateTime(until, locale)}</span>
                        </Button>
                    );
                })}
                {snoozedUntil ? (
                    <Button variant="ghost" onClick={() => onPick(null)}>
                        {t("snooze.wake")}
                    </Button>
                ) : null}
            </div>
        </Dialog>
    );
}

/**
 * Merge this ticket into another open ticket of the same shop. The source closes with a link to
 * the target, its messages show inline there, and the shop is told.
 */
function MergeDialog({
    open,
    onOpenChange,
    ticket,
    t,
    locale,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    ticket: SupportTicket;
    t: SupportT;
    locale: string;
}) {
    const router = useRouter();
    const candidates = useSupportTickets(
        { shop: ticket.shop.id, view: "all", page: 1, limit: 50 },
        { scope: ticket.shop.id, poll: false },
    );
    const merge = useMergeSupportTicket(ticket.id);
    const [target, setTarget] = useState<number | null>(null);
    const [error, setError] = useState<string | null>(null);
    const rows = (candidates.data?.data ?? []).filter((row) => row.id !== ticket.id && row.status !== "closed");
    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
            title={t("merge.title", { n: ticketNumber(ticket.number, locale) })}
            description={t("merge.body")}
            footer={
                <>
                    <Button variant="ghost" onClick={() => onOpenChange(false)}>
                        {t("common.cancel")}
                    </Button>
                    <Button
                        variant="primary"
                        disabled={target === null || merge.isPending}
                        onClick={() =>
                            target !== null &&
                            merge.mutate(target, {
                                onSuccess: (result) => {
                                    onOpenChange(false);
                                    toast.add({ title: t("merge.done"), data: { tone: "success" } });
                                    router.push(routes.support.ticket.generate({ id: result.id }));
                                },
                                onError: (err) => setError(serverMessage(err) ?? t("merge.failed")),
                            })
                        }
                    >
                        <GitMerge className="size-4" aria-hidden="true" />
                        {t("merge.confirm")}
                    </Button>
                </>
            }
        >
            <div className="flex max-h-80 flex-col gap-1 overflow-auto">
                {candidates.isPending ? <Skeleton className="h-10 w-full" /> : null}
                {!candidates.isPending && rows.length === 0 ? (
                    <p className="py-4 text-center text-muted-foreground text-sm">{t("merge.none")}</p>
                ) : null}
                {rows.length > 0 ? (
                    <RadioGroup
                        aria-label={t("merge.pick")}
                        value={target === null ? "" : String(target)}
                        onValueChange={(next) => setTarget(Number(next))}
                        className="flex flex-col gap-1"
                    >
                        {rows.map((row) => (
                            <RadioCard key={row.id} value={String(row.id)} className="gap-2 px-3 py-2 text-sm">
                                <bdi dir="ltr" className="font-mono text-muted-foreground text-xs">
                                    #{ticketNumber(row.number, locale)}
                                </bdi>
                                <bdi dir="auto" className="min-w-0 flex-1 truncate">
                                    {row.subject}
                                </bdi>
                                <SupportStatusPill status={row.status} />
                            </RadioCard>
                        ))}
                    </RadioGroup>
                ) : null}
                {error ? (
                    <p role="alert" className="text-danger text-xs">
                        {error}
                    </p>
                ) : null}
            </div>
        </Dialog>
    );
}

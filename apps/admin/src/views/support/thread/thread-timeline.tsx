"use client";

import { glideIntoView } from "@raayti/panel-kit/glide";
import { OverlayTarget } from "@raayti/panel-kit/motion";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";

import { formatFileSize } from "#/components/media-library/types";
import { MediaViewer, type ViewerItem } from "#/components/media-viewer/media-viewer";
import { CheckCheck, Download, FileText, Sparkles } from "#/icons";
import { calendarDayDiff, formatDate, formatDateTime, formatOrderNumber, formatRelativeDay, formatTime } from "#/lib/format";
import {
    type SupportAttachment,
    type SupportEvent,
    type SupportMessage,
    type SupportTicket,
    supportAttachmentUrl,
    useSupportMeta,
} from "#/lib/queries/support";
import { useShopSlug } from "#/lib/shop/shop-context";
import { isImageType } from "#/lib/support/attachments";
import { buildTimeline, type TimelineAuthor, type TimelineEntry, type TimelineItem } from "#/lib/support/timeline";
import { cn } from "#/lib/utils";

import { LightBody } from "../light-body";
import { AgentAvatar, PersonAvatar } from "../parts/people";
import { topicName } from "../parts/start-fields";

import { TypingDots } from "./typing-dots";

/** Event kinds the thread draws as a one-line note; anything else (internal) never reaches the shop. */
const SHOWN_EVENTS = new Set([
    "status",
    "category",
    "escalated",
    "reopened",
    "merged",
    "merged_from",
    "followup",
    "incident_linked",
    "incident_unlinked",
    "feature_linked",
    "access_granted",
    "access_revoked",
    "shared",
    "cc",
    "csat",
]);

/** Room above a landing anchor for the sticky record header (`--record-header-height`) and a breath. */
const ANCHOR_MARGIN = "scroll-mt-[calc(var(--record-header-height,0px)+1.5rem)]";

type Item = TimelineItem<SupportMessage, SupportEvent>;
type Group = Extract<Item, { kind: "group" }>;

function time(value: string | null): number {
    return value === null ? 0 : Date.parse(value);
}

function authorOf(message: SupportMessage): TimelineAuthor {
    if (message.author_kind === "member") return { kind: "member", key: String(message.member?.user_id ?? "?") };
    if (message.author_kind === "operator") return { kind: "operator", key: message.agent?.name ?? "raayti" };
    return { kind: "system", key: "system" };
}

/**
 * The conversation as a support-desk timeline (`docs/support.md` §2 "Thread"). Every message sits in
 * one column with its author's face at the inline start, so long technical threads read top to bottom
 * without zig-zagging: Raayti's replies on a soft violet surface with the agent's photo, name and a
 * «تیم رایتی» badge, the shop's own on a neutral one. Consecutive messages from one author share a
 * header, days are marked, status changes and the like are quiet centred lines, and a divider marks
 * where the reader left off. Images open the shared viewer; other files are download cards. «دیده
 * شد» sits under the shop's last message once someone else has read it.
 */
export function ThreadTimeline({ ticket }: { ticket: SupportTicket }) {
    const t = useTranslations("Support.thread");
    const shop = useShopSlug();
    const [viewing, setViewing] = useState<number | null>(null);
    /** The read position when the thread opened; reading it moves the live one, the divider stays put. */
    const [readAtOpen] = useState(() => ticket.my_last_read_message_id);
    /** "Today" for the day labels, fixed when the thread opens. */
    const [now] = useState(() => new Date());

    const items = useMemo<Item[]>(() => {
        const entries: Array<TimelineEntry<SupportMessage, SupportEvent>> = [
            ...ticket.messages.map((message) => ({
                kind: "message" as const,
                id: message.id,
                at: time(message.created_at),
                author: authorOf(message),
                mine: message.mine,
                value: message,
            })),
            ...ticket.events
                .filter((event) => SHOWN_EVENTS.has(event.kind))
                .map((event) => ({ kind: "event" as const, id: event.id, at: time(event.created_at), value: event })),
        ];
        return buildTimeline(entries, readAtOpen);
    }, [ticket.messages, ticket.events, readAtOpen]);

    const images = useMemo<ViewerItem[]>(
        () =>
            ticket.messages.flatMap((message) =>
                message.attachments
                    .filter((attachment) => isImageType(attachment.mime))
                    .map((attachment) => ({
                        id: attachment.id,
                        src: supportAttachmentUrl(attachment, shop),
                        alt: attachment.filename,
                        label: attachment.filename,
                        width: attachment.width,
                        height: attachment.height,
                    })),
            ),
        [ticket.messages, shop],
    );
    const lastShopMessage = [...ticket.messages].reverse().find((message) => message.author_kind === "member");
    const typing = ticket.agent_typing;

    /**
     * Open where the reader should start, once: the «پیام‌های تازه» divider when something arrived
     * since their last visit, else the latest message (its top, so a long reply reads from its start).
     * The page glides there rather than jumping, so the reader sees there is more above.
     * Later refetches never move the page. The scroll margin keeps the anchor clear of the sticky header.
     */
    const list = useRef<HTMLOListElement>(null);
    const landed = useRef(false);
    useEffect(() => {
        if (landed.current) return;
        const root = list.current;
        if (root === null || items.length === 0) return;
        landed.current = true;
        const anchor =
            root.querySelector<HTMLElement>("[data-thread-anchor=unread]") ??
            [...root.querySelectorAll<HTMLElement>("[data-thread-anchor=message]")].at(-1) ??
            null;
        if (anchor !== null) glideIntoView(anchor);
    }, [items.length]);

    return (
        <section aria-label={t("conversation")} className="rounded-lg border border-border bg-card px-3 py-4 sm:px-5 sm:py-5">
            <ol ref={list} className="flex flex-col">
                {items.map((item) => (
                    <TimelineRow
                        key={item.key}
                        item={item}
                        now={now}
                        lastShopId={lastShopMessage?.id ?? null}
                        onOpenImage={setViewing}
                    />
                ))}
                {typing ? (
                    <li className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 pt-3" aria-live="polite">
                        <AgentAvatar name={typing.name} src={typing.avatar_url} />
                        <p className="flex items-center gap-2 self-center text-link text-meta">
                            <TypingDots />
                            {t("state.typing", { name: typing.first_name ?? typing.name ?? "" })}
                        </p>
                    </li>
                ) : null}
            </ol>
            <OverlayTarget target={viewing} identity={() => "viewer"}>
                {(target, { open }) => (
                    <MediaViewer
                        open={open && images.length > 0}
                        items={images}
                        activeId={viewing ?? target}
                        onActiveChange={setViewing}
                        onClose={() => setViewing(null)}
                    />
                )}
            </OverlayTarget>
        </section>
    );
}

function TimelineRow({
    item,
    now,
    lastShopId,
    onOpenImage,
}: {
    item: Item;
    now: Date;
    lastShopId: number | null;
    onOpenImage: (id: number) => void;
}) {
    switch (item.kind) {
        case "day":
            return <DaySeparator at={item.at} now={now} />;
        case "unread":
            return <UnreadDivider />;
        case "event":
            return (
                <li className="py-2">
                    <EventLine event={item.entry.value} />
                </li>
            );
        default:
            return <MessageGroup group={item} lastShopId={lastShopId} onOpenImage={onOpenImage} />;
    }
}

/** «امروز», «دیروز», else the weekday and date (with the year when it is not this year's). */
function DaySeparator({ at, now }: { at: number; now: Date }) {
    const locale = useLocale() as Locale;
    const iso = new Date(at).toISOString();
    const near = Math.abs(calendarDayDiff(iso, now)) <= 1 ? formatRelativeDay(iso, locale, now, 1) : null;
    const sameYear = new Date(at).getFullYear() === now.getFullYear();
    const label =
        near ??
        formatDate(iso, locale, { weekday: "long", day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }) });
    return (
        <li className="flex items-center gap-3 pt-4 pb-2 first:pt-0">
            <span aria-hidden="true" className="h-px flex-1 bg-border-subtle" />
            <span className="rounded-full border border-border-subtle px-2.5 py-0.5 font-medium text-micro text-muted-foreground">
                {label}
            </span>
            <span aria-hidden="true" className="h-px flex-1 bg-border-subtle" />
        </li>
    );
}

/** Where the reader left off: everything below it arrived since their last visit. */
function UnreadDivider() {
    const t = useTranslations("Support.thread.message");
    return (
        <li data-thread-anchor="unread" className={cn("flex items-center gap-3 py-2", ANCHOR_MARGIN)}>
            <span aria-hidden="true" className="h-px flex-1 bg-selected-border" />
            <span className="font-medium text-link text-micro">{t("unread")}</span>
            <span aria-hidden="true" className="h-px flex-1 bg-selected-border" />
        </li>
    );
}

function MessageGroup({
    group,
    lastShopId,
    onOpenImage,
}: {
    group: Group;
    lastShopId: number | null;
    onOpenImage: (id: number) => void;
}) {
    const t = useTranslations("Support.thread.message");
    const locale = useLocale() as Locale;
    const first = group.messages[0]!.value;
    const fromRaayti = first.author_kind !== "member";
    const system = first.author_kind === "system";
    const name = fromRaayti ? (first.agent?.name ?? t("raayti")) : first.mine ? t("you") : (first.member?.name ?? t("teammate"));

    return (
        <li data-thread-anchor="message" className={cn("py-2", ANCHOR_MARGIN)}>
            <article className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3">
                <div className="pt-0.5">
                    {fromRaayti ? (
                        <AgentAvatar name={system ? null : first.agent?.name} src={first.agent?.avatar_url} />
                    ) : (
                        <PersonAvatar name={first.member?.name ?? name} src={first.member?.avatar_url} />
                    )}
                </div>
                <div className="flex min-w-0 flex-col gap-1.5">
                    <header className="flex min-h-6 flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-semibold text-foreground text-ui">{name}</span>
                        {fromRaayti && !system ? (
                            <span className="inline-flex h-[18px] items-center rounded bg-accent-subtle px-1.5 font-medium text-accent-subtle-foreground text-micro">
                                {t("team")}
                            </span>
                        ) : null}
                        {first.created_at ? (
                            <time
                                dateTime={first.created_at}
                                title={formatDateTime(first.created_at, locale)}
                                className="text-meta text-muted-foreground tabular-nums"
                            >
                                {formatTime(first.created_at, locale)}
                            </time>
                        ) : null}
                    </header>
                    {group.messages.map(({ value: message }) => (
                        <MessageBody
                            key={message.id}
                            message={message}
                            tone={system ? "system" : fromRaayti ? "raayti" : "shop"}
                            showSeen={message.id === lastShopId}
                            onOpenImage={onOpenImage}
                        />
                    ))}
                </div>
            </article>
        </li>
    );
}

const TONE = {
    raayti: "border border-selected-border bg-accent-subtle",
    shop: "bg-inset",
    system: "border border-border-subtle border-dashed text-muted-foreground",
} as const;

function MessageBody({
    message,
    tone,
    showSeen,
    onOpenImage,
}: {
    message: SupportMessage;
    tone: keyof typeof TONE;
    showSeen: boolean;
    onOpenImage: (id: number) => void;
}) {
    const t = useTranslations("Support.thread.message");
    const locale = useLocale() as Locale;
    const seen = message.seen_by.filter((person) => person.name !== null);
    const hasText = message.body.trim().length > 0;
    return (
        <div className="flex min-w-0 flex-col gap-1.5" id={`message-${message.id}`}>
            {message.merged_from_number !== null || message.via_ai ? (
                <p className="flex flex-wrap items-center gap-x-2 text-micro text-muted-foreground">
                    {message.merged_from_number !== null ? (
                        <span className="tabular-nums">
                            {t("mergedFrom", { number: formatOrderNumber(message.merged_from_number, locale) })}
                        </span>
                    ) : null}
                    {message.via_ai ? (
                        <span className="inline-flex items-center gap-1">
                            <Sparkles className="size-3" aria-hidden="true" />
                            {t("viaAi")}
                        </span>
                    ) : null}
                </p>
            ) : null}
            {hasText ? (
                <div
                    className={cn("w-fit min-w-0 max-w-[min(72ch,100%)] rounded-lg px-3.5 py-2.5", TONE[tone])}
                    title={message.created_at ? formatDateTime(message.created_at, locale) : undefined}
                >
                    <LightBody source={message.body} />
                </div>
            ) : null}
            {message.attachments.length > 0 ? <Attachments attachments={message.attachments} onOpenImage={onOpenImage} /> : null}
            {showSeen && seen.length > 0 ? (
                <p className="flex items-center gap-1 text-micro text-muted-foreground">
                    <CheckCheck className="size-3" aria-hidden="true" />
                    {t("seenBy", { names: seen.map((person) => person.name).join(t("namesJoin")) })}
                </p>
            ) : null}
        </div>
    );
}

function Attachments({ attachments, onOpenImage }: { attachments: SupportAttachment[]; onOpenImage: (id: number) => void }) {
    const t = useTranslations("Support.thread.message");
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const pictures = attachments.filter((attachment) => isImageType(attachment.mime));
    const files = attachments.filter((attachment) => !isImageType(attachment.mime));
    return (
        <div className="flex max-w-[min(36rem,100%)] flex-col gap-2">
            {pictures.length > 0 ? (
                <ul className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-2">
                    {pictures.map((attachment) => (
                        <li key={attachment.id}>
                            <button
                                type="button"
                                onClick={() => onOpenImage(attachment.id)}
                                aria-label={t("openImage", { name: attachment.filename })}
                                title={attachment.filename}
                                className="group block aspect-[4/3] w-full overflow-hidden rounded-md border border-border bg-inset outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                            >
                                {/* oxlint-disable-next-line nextjs/no-img-element -- a private attachment streamed by the admin proxy; next/image would cache it publicly */}
                                <img
                                    src={supportAttachmentUrl(attachment, shop)}
                                    alt=""
                                    className="size-full object-cover transition-transform duration-200 group-hover:scale-[1.03] motion-reduce:transition-none"
                                    loading="lazy"
                                />
                            </button>
                        </li>
                    ))}
                </ul>
            ) : null}
            {files.length > 0 ? (
                <ul className="flex flex-col gap-1.5">
                    {files.map((attachment) => (
                        <li key={attachment.id}>
                            <a
                                href={supportAttachmentUrl(attachment, shop)}
                                download={attachment.filename}
                                aria-label={t("download", { name: attachment.filename })}
                                className="flex h-12 max-w-80 items-center gap-2.5 rounded-md border border-border bg-card ps-2 pe-3 outline-none hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
                            >
                                <span className="grid size-8 shrink-0 place-items-center rounded bg-inset text-muted-foreground">
                                    <FileText className="size-4" aria-hidden="true" />
                                </span>
                                <span className="flex min-w-0 flex-1 flex-col">
                                    <bdi className="truncate text-ui">{attachment.filename}</bdi>
                                    <span className="text-micro text-muted-foreground">
                                        {formatFileSize(attachment.size, locale)}
                                    </span>
                                </span>
                                <Download className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                            </a>
                        </li>
                    ))}
                </ul>
            ) : null}
        </div>
    );
}

/** One quiet centred line: who did what, at what time. */
function EventLine({ event }: { event: SupportEvent }) {
    const t = useTranslations("Support.thread.events");
    const common = useTranslations("Support.common");
    const locale = useLocale() as Locale;
    const meta = useSupportMeta();
    const actorName =
        event.actor_kind === "member"
            ? (event.member?.name ?? t("someone"))
            : event.actor_kind === "operator"
              ? (event.agent?.first_name ?? event.agent?.name ?? t("raayti"))
              : t("raayti");
    /**
     * Names are often Latin emails: wrapped in first-strong isolates (the plain-text form of `<bdi>`),
     * so the rest of the Persian line never jumps around them.
     */
    const actor = `\u2068${actorName}\u2069`;
    const text = (() => {
        switch (event.kind) {
            case "status": {
                const to = typeof event.to === "string" ? event.to : null;
                return to && common.has(`status.${to}`)
                    ? t("status", { actor, status: common(`status.${to}` as never) })
                    : t("statusChanged", { actor });
            }
            case "category": {
                const topic = meta.data?.topics.find((item) => item.key === event.to);
                return t("category", { actor, topic: topic ? topicName(topic, locale) : String(event.to ?? "") });
            }
            default:
                return t.has(`kinds.${event.kind}`)
                    ? t(`kinds.${event.kind}` as never, { actor } as never)
                    : t("updated", { actor });
        }
    })();
    return (
        <p className="mx-auto flex max-w-[48ch] items-center justify-center gap-2 text-balance text-center text-micro text-muted-foreground">
            <span aria-hidden="true" className="size-1 shrink-0 rounded-full bg-control" />
            <span>
                {text}
                {event.created_at ? (
                    <time
                        dateTime={event.created_at}
                        title={formatDateTime(event.created_at, locale)}
                        className="ms-1.5 text-faint tabular-nums"
                    >
                        {formatTime(event.created_at, locale)}
                    </time>
                ) : null}
            </span>
        </p>
    );
}

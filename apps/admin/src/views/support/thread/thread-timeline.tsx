"use client";

import { OverlayTarget } from "@raayti/panel-kit/motion";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { formatFileSize } from "#/components/media-library/types";
import { MediaViewer, type ViewerItem } from "#/components/media-viewer/media-viewer";
import { UserAvatar } from "#/components/UserAvatar";
import { CheckCheck, FileText, LifeBuoy, Sparkles } from "#/icons";
import { formatDateTime, formatOrderNumber, formatRelativeTime } from "#/lib/format";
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
import { cn } from "#/lib/utils";

import { LightBody } from "../light-body";
import { topicName } from "../parts/start-fields";

type Entry = { kind: "message"; at: number; message: SupportMessage } | { kind: "event"; at: number; event: SupportEvent };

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

function time(value: string | null): number {
    return value === null ? 0 : Date.parse(value);
}

/**
 * The conversation in time order: messages as bubbles (the member's own on the inline end, Raayti's
 * on the start, signed «{نام} از تیم رایتی»), events as quiet centred lines, images as thumbnails
 * that open the shared image viewer, other files as download rows, and «دیده شد» under the shop's
 * last message once someone else has read it.
 */
export function ThreadTimeline({ ticket }: { ticket: SupportTicket }) {
    const t = useTranslations("Support.thread");
    const shop = useShopSlug();
    const [viewing, setViewing] = useState<number | null>(null);

    const entries = useMemo<Entry[]>(() => {
        const list: Entry[] = [
            ...ticket.messages.map((message) => ({ kind: "message" as const, at: time(message.created_at), message })),
            ...ticket.events
                .filter((event) => SHOWN_EVENTS.has(event.kind))
                .map((event) => ({ kind: "event" as const, at: time(event.created_at), event })),
        ];
        return list.sort((a, b) => a.at - b.at);
    }, [ticket.messages, ticket.events]);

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

    return (
        <section aria-label={t("conversation")} className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4">
            <ol className="flex flex-col gap-4">
                {entries.map((entry) =>
                    entry.kind === "message" ? (
                        <li key={`m${entry.message.id}`}>
                            <MessageBubble
                                message={entry.message}
                                showSeen={entry.message.id === lastShopMessage?.id}
                                onOpenImage={setViewing}
                            />
                        </li>
                    ) : (
                        <li key={`e${entry.event.id}`}>
                            <EventLine event={entry.event} />
                        </li>
                    ),
                )}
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

function MessageBubble({
    message,
    showSeen,
    onOpenImage,
}: {
    message: SupportMessage;
    showSeen: boolean;
    onOpenImage: (id: number) => void;
}) {
    const t = useTranslations("Support.thread.message");
    const common = useTranslations("Support.common");
    const locale = useLocale() as Locale;
    const fromShop = message.author_kind === "member";
    const system = message.author_kind === "system";
    const agentName = message.agent?.first_name ?? message.agent?.name ?? null;
    const author = fromShop
        ? message.mine
            ? t("you")
            : (message.member?.name ?? t("teammate"))
        : agentName
          ? common("agentFromTeam", { name: agentName })
          : t("raayti");
    const seen = message.seen_by.filter((person) => person.name !== null);

    return (
        <article className={cn("flex gap-2.5", fromShop && "flex-row-reverse")}>
            {fromShop ? (
                <UserAvatar
                    image={null}
                    displayName={message.member?.name ?? author}
                    email={message.member?.name ?? ""}
                    px={28}
                    className="size-7 shrink-0"
                />
            ) : (
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-inset text-muted-foreground">
                    <LifeBuoy className="size-4" aria-hidden="true" />
                </span>
            )}
            <div className={cn("flex min-w-0 max-w-[min(36rem,85%)] flex-col gap-1", fromShop && "items-end")}>
                <header className="flex items-baseline gap-2 text-meta">
                    <span className="font-medium text-foreground">{author}</span>
                    {message.created_at ? (
                        <time
                            dateTime={message.created_at}
                            title={formatDateTime(message.created_at, locale)}
                            className="text-muted-foreground"
                        >
                            {formatRelativeTime(message.created_at, locale)}
                        </time>
                    ) : null}
                    {message.merged_from_number !== null ? (
                        <span className="text-muted-foreground tabular-nums">
                            {t("mergedFrom", { number: formatOrderNumber(message.merged_from_number, locale) })}
                        </span>
                    ) : null}
                    {message.via_ai ? (
                        <span className="inline-flex items-center gap-0.5 text-muted-foreground">
                            <Sparkles className="size-3" aria-hidden="true" />
                            {t("viaAi")}
                        </span>
                    ) : null}
                </header>
                <div
                    className={cn(
                        "rounded-lg px-3 py-2 text-body leading-7",
                        fromShop
                            ? "bg-selected text-foreground"
                            : system
                              ? "bg-inset text-muted-foreground"
                              : "border border-border bg-card",
                    )}
                >
                    <LightBody source={message.body} />
                </div>
                {message.attachments.length > 0 ? (
                    <Attachments attachments={message.attachments} onOpenImage={onOpenImage} />
                ) : null}
                {showSeen && seen.length > 0 ? (
                    <p className="flex items-center gap-1 text-micro text-muted-foreground">
                        <CheckCheck className="size-3" aria-hidden="true" />
                        {t("seenBy", { names: seen.map((person) => person.name).join(t("namesJoin")) })}
                    </p>
                ) : null}
            </div>
        </article>
    );
}

function Attachments({ attachments, onOpenImage }: { attachments: SupportAttachment[]; onOpenImage: (id: number) => void }) {
    const t = useTranslations("Support.thread.message");
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return (
        <ul className="flex flex-wrap gap-2">
            {attachments.map((attachment) =>
                isImageType(attachment.mime) ? (
                    <li key={attachment.id}>
                        <button
                            type="button"
                            onClick={() => onOpenImage(attachment.id)}
                            aria-label={t("openImage", { name: attachment.filename })}
                            className="block size-20 overflow-hidden rounded-md border border-border bg-inset outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                        >
                            {/* oxlint-disable-next-line nextjs/no-img-element -- a private attachment streamed by the admin proxy; next/image would cache it publicly */}
                            <img
                                src={supportAttachmentUrl(attachment, shop)}
                                alt=""
                                className="size-full object-cover"
                                loading="lazy"
                            />
                        </button>
                    </li>
                ) : (
                    <li key={attachment.id}>
                        <a
                            href={supportAttachmentUrl(attachment, shop)}
                            download={attachment.filename}
                            className="flex h-10 max-w-64 items-center gap-2 rounded-md border border-border bg-card px-2.5 text-meta hover:bg-accent"
                        >
                            <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                            <bdi className="truncate">{attachment.filename}</bdi>
                            <span className="shrink-0 text-muted-foreground">{formatFileSize(attachment.size, locale)}</span>
                        </a>
                    </li>
                ),
            )}
        </ul>
    );
}

/** One quiet line: who did what, when. */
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
        <p className="flex items-center gap-3 text-meta text-muted-foreground">
            <span aria-hidden="true" className="h-px flex-1 bg-border-subtle" />
            <span className="text-center">
                {text}
                {event.created_at ? (
                    <span className="ms-1.5 text-faint">· {formatRelativeTime(event.created_at, locale)}</span>
                ) : null}
            </span>
            <span aria-hidden="true" className="h-px flex-1 bg-border-subtle" />
        </p>
    );
}

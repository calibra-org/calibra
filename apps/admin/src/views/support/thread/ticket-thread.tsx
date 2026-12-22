"use client";

import { useTabAttention, useTabTitle } from "@raayti/panel-kit/tab";
import type { Locale } from "@raayti/shared/i18n";
import { titleParts, titleValue } from "@raayti/shared/tab";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { RecordBanner } from "#/components/record/next-step";
import { type RecordMenuItem, RecordOverflowMenu } from "#/components/record/record-header";
import { RecordPage } from "#/components/record/record-page";
import { RecordPageSkeleton } from "#/components/record/record-skeleton";
import { RecordLoadError, RecordNotFound } from "#/components/record/record-states";
import { StatusBadge } from "#/components/StatusBadge";
import { Button } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import type { SupportEditorHandle } from "#/components/ui/lazy-support-editor";
import { Spinner } from "#/components/ui/spinner";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { AlertTriangle, Flag } from "#/icons";
import { formatOrderNumber, formatRelativeTime } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { proxyErrorMessage, proxyErrorStatus } from "#/lib/queries/api-client";
import {
    type SupportTicket,
    useMarkSupportTicketRead,
    useSupportMeta,
    useSupportTicket,
    useSupportTicketAction,
    useSupportTicketStream,
} from "#/lib/queries/support";
import { routes } from "#/lib/routes";
import { useShop } from "#/lib/shop/shop-context";

import { AgentAvatar } from "../parts/people";
import { topicName } from "../parts/start-fields";
import { useMomentText } from "../reply-by";
import { supportStatusTone } from "../status-tone";

import { ThreadAside } from "./thread-aside";
import { ThreadComposer } from "./thread-composer";
import { CsatCard } from "./thread-csat";
import { ThreadTimeline } from "./thread-timeline";
import { TypingDots } from "./typing-dots";

/**
 * One ticket (`docs/support.md` §2 "Thread"): the conversation with its status changes and read
 * receipts, live over Transmit (a reply, the agent typing), the composer (a reply reopens a solved
 * ticket; a closed one offers a linked follow-up), solve and escalate, the rating once solved, and
 * the aside with whose turn it is, the reply-by time, the linked records, the people and access.
 */
export function TicketThread({ id }: { id: number }): ReactNode {
    const t = useTranslations("Support.thread");
    const query = useSupportTicket(id);
    useSupportTicketStream(id);
    if (!Number.isInteger(id) || id <= 0 || proxyErrorStatus(query.error) === 404) {
        return <RecordNotFound resource={t("resource")} backHref={routes.support.list.generate()} backLabel={t("backToList")} />;
    }
    if (query.data === undefined) {
        if (query.isError) return <RecordLoadError onRetry={() => void query.refetch()} isRetrying={query.isFetching} />;
        return <RecordPageSkeleton archetype="split" mainCards={2} asideCards={3} />;
    }
    return <TicketRecord ticket={query.data} />;
}

function TicketRecord({ ticket }: { ticket: SupportTicket }) {
    const t = useTranslations("Support.thread");
    const common = useTranslations("Support.common");
    const locale = useLocale() as Locale;
    const meta = useSupportMeta();
    const action = useSupportTicketAction(ticket.id);
    const markRead = useMarkSupportTicketRead(ticket.id);
    const { impersonatedBy } = useShop();
    const [escalating, setEscalating] = useState(false);
    const composerRef = useRef<SupportEditorHandle | null>(null);
    const topic = meta.data?.topics.find((item) => item.key === ticket.category_key);
    const number = formatOrderNumber(ticket.number, locale);
    const tTab = useTranslations("Tab.live");
    useTabTitle(
        titleParts(
            tTab("ticket", { number }),
            ticket.status === "awaiting_you" ? common("status.awaiting_you") : titleValue(ticket.subject, locale),
        ),
    );

    /**
     * Reading the thread clears its unread dot and sends the read receipt, once per newest message. A
     * console operator signed in as the member never reads on their behalf, and a tab left open in the
     * background reads nothing until someone is back at it.
     */
    const newest = ticket.messages.at(-1)?.id ?? null;
    const here = useTabAttention();
    const markedFor = useRef<number | null>(null);
    useEffect(() => {
        if (impersonatedBy !== null || !here) return;
        if (newest === null || markedFor.current === newest) return;
        if (ticket.my_last_read_message_id !== null && ticket.my_last_read_message_id >= newest && !ticket.unread) return;
        markedFor.current = newest;
        markRead.mutate();
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- fires per newest message; the mutation object changes every render
    }, [newest, ticket.my_last_read_message_id, ticket.unread, impersonatedBy, here]);

    const solve = async () => {
        try {
            await action.mutateAsync({ action: "solve" });
            toast.add({ title: t("feedback.solved"), timeout: 3000, data: { tone: "success" } });
        } catch (error) {
            toast.add({ title: proxyErrorMessage(error) ?? t("feedback.failed"), timeout: 5000, data: { tone: "error" } });
        }
    };

    const overflow: RecordMenuItem[] = ticket.can.escalate
        ? [
              {
                  id: "escalate",
                  label: t("actions.escalate"),
                  icon: <Flag aria-hidden="true" />,
                  onSelect: () => setEscalating(true),
              },
          ]
        : [];

    const subtitle = [
        `#${number}`,
        topic ? topicName(topic, locale) : null,
        ticket.created_at ? t("opened", { when: formatRelativeTime(ticket.created_at, locale) }) : null,
    ]
        .filter((part) => part !== null)
        .join(" · ");

    return (
        <RecordPage
            archetype="split"
            header={{
                title: ticket.subject,
                subtitle,
                back: { href: routes.support.list.generate(), label: t("backToList") },
                badges: (
                    <>
                        <StatusBadge tone={supportStatusTone(ticket.status)}>{common(`status.${ticket.status}`)}</StatusBadge>
                        {ticket.escalated ? <StatusBadge tone="danger">{t("escalatedBadge")}</StatusBadge> : null}
                    </>
                ),
                overflow: overflow.length > 0 ? <RecordOverflowMenu items={overflow} /> : undefined,
                actions: ticket.can.solve ? (
                    <Button variant="outline" size="sm" onClick={() => void solve()} disabled={action.isPending}>
                        {action.isPending && action.variables?.action === "solve" ? <Spinner size="xs" /> : null}
                        {t("actions.solve")}
                    </Button>
                ) : undefined,
            }}
            banner={<ThreadBanner ticket={ticket} />}
            lead={<StatusCard ticket={ticket} />}
            main={
                <>
                    <ThreadTimeline ticket={ticket} />
                    {ticket.can.rate ||
                    (ticket.csat.face !== null && (ticket.status === "solved" || ticket.status === "closed")) ? (
                        <CsatCard ticket={ticket} onReplyInstead={() => composerRef.current?.focus()} />
                    ) : null}
                    <ThreadComposer ticket={ticket} editorRef={composerRef} />
                </>
            }
            aside={<ThreadAside ticket={ticket} />}
        >
            <EscalateDialog
                open={escalating}
                onOpenChange={setEscalating}
                pending={action.isPending}
                onConfirm={async (reason) => {
                    try {
                        await action.mutateAsync({ action: "escalate", reason: reason || undefined });
                        setEscalating(false);
                        toast.add({ title: t("feedback.escalated"), timeout: 3000, data: { tone: "success" } });
                    } catch (error) {
                        toast.add({
                            title: proxyErrorMessage(error) ?? t("feedback.failed"),
                            timeout: 5000,
                            data: { tone: "error" },
                        });
                    }
                }}
            />
        </RecordPage>
    );
}

/** Merged, a known incident, or a follow-up of an earlier ticket: one line under the header. */
function ThreadBanner({ ticket }: { ticket: SupportTicket }) {
    const t = useTranslations("Support.thread.banner");
    const locale = useLocale() as Locale;
    if (ticket.merged_into) {
        return (
            <RecordBanner
                tone="info"
                action={
                    <Button
                        size="xs"
                        variant="outline"
                        render={<Link href={routes.support.detail.generate({ id: ticket.merged_into.id }) as never} />}
                    >
                        {t("openMerged")}
                    </Button>
                }
            >
                {t("merged", { number: formatOrderNumber(ticket.merged_into.number, locale) })}
            </RecordBanner>
        );
    }
    if (ticket.incident) {
        return (
            <RecordBanner tone="warning" icon={AlertTriangle}>
                {t("incident", { title: ticket.incident.title })}
            </RecordBanner>
        );
    }
    if (ticket.followup_of) {
        return (
            <RecordBanner
                tone="neutral"
                action={
                    <Button
                        size="xs"
                        variant="ghost"
                        render={<Link href={routes.support.detail.generate({ id: ticket.followup_of.id }) as never} />}
                    >
                        {t("openEarlier")}
                    </Button>
                }
            >
                {t("followupOf", { number: formatOrderNumber(ticket.followup_of.number, locale) })}
            </RecordBanner>
        );
    }
    return null;
}

/** Whose turn it is, in words, and (while Raayti owes the answer) the concrete reply-by time. */
function StatusCard({ ticket }: { ticket: SupportTicket }) {
    const t = useTranslations("Support.thread.state");
    const common = useTranslations("Support.common");
    const moment = useMomentText();
    const agent = ticket.assignee?.first_name ?? ticket.assignee?.name ?? null;
    const typing = ticket.agent_typing?.first_name ?? ticket.agent_typing?.name ?? null;
    return (
        <section className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4">
            <div className="flex items-center justify-between gap-2">
                <StatusBadge tone={supportStatusTone(ticket.status)}>{common(`status.${ticket.status}`)}</StatusBadge>
                {agent ? (
                    <span className="flex min-w-0 items-center gap-1.5 text-meta text-muted-foreground">
                        <AgentAvatar name={ticket.assignee?.name} src={ticket.assignee?.avatar_url} size="sm" />
                        <span className="truncate">{common("agentFromTeam", { name: agent })}</span>
                    </span>
                ) : null}
            </div>
            <p className="text-ui text-foreground">{t(`meaning.${ticket.status}`)}</p>
            {ticket.our_turn && ticket.expected_reply_at ? (
                <p className="text-meta text-muted-foreground">{t("replyBy", { when: moment(ticket.expected_reply_at) })}</p>
            ) : null}
            {ticket.our_turn && !ticket.expected_reply_at ? (
                <p className="text-meta text-muted-foreground">{t("queued")}</p>
            ) : null}
            {typing ? (
                <p className="flex items-center gap-1.5 text-link text-meta" aria-live="polite">
                    <TypingDots />
                    {t("typing", { name: typing })}
                </p>
            ) : null}
        </section>
    );
}

function EscalateDialog({
    open,
    onOpenChange,
    pending,
    onConfirm,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    pending: boolean;
    onConfirm: (reason: string) => Promise<void>;
}) {
    const t = useTranslations("Support.thread.escalate");
    const [reason, setReason] = useState("");
    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
            size="sm"
            title={t("title")}
            description={t("description")}
            footer={
                <>
                    <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                        {t("cancel")}
                    </Button>
                    <Button type="button" variant="primary" isLoading={pending} onClick={() => void onConfirm(reason.trim())}>
                        {t("confirm")}
                    </Button>
                </>
            }
        >
            <Textarea
                rows={3}
                value={reason}
                maxLength={1000}
                placeholder={t("placeholder")}
                aria-label={t("reason")}
                onChange={(event) => setReason(event.target.value)}
            />
        </Dialog>
    );
}

"use client";

import { lightMarkdownToText } from "@raayti/shared/light-markdown";
import { useTranslations } from "next-intl";
import { type ReactNode, type RefObject, useRef, useState } from "react";

import { Button } from "#/components/ui/button";
import { LazySupportEditor, type SupportEditorHandle } from "#/components/ui/lazy-support-editor";
import { toast } from "#/components/ui/toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import { Camera, Paperclip, Send } from "#/icons";
import { useRouter } from "#/lib/i18n/navigation";
import { proxyErrorMessage, proxyErrorStatus } from "#/lib/queries/api-client";
import {
    type SupportTicket,
    useFollowupSupportTicket,
    useReplySupportTicket,
    useSupportMeta,
    useSupportTypingBeat,
} from "#/lib/queries/support";
import { routes } from "#/lib/routes";
import { DEFAULT_ATTACHMENT_LIMITS } from "#/lib/support/attachments";

import { AttachmentDropArea, AttachmentTray, useAttachmentPickers, useAttachmentQueue } from "../parts/attachments";
import { AgentAvatar } from "../parts/people";

/** At most one typing heartbeat per this many milliseconds. */
const TYPING_BEAT_MS = 4000;

/**
 * The reply box under the thread. A reply on a solved ticket reopens it (the hint says so first);
 * a closed ticket swaps it for «پیگیری جدید», which opens a linked follow-up and goes there. Paste,
 * drop and the file / camera buttons attach files; typing sends a heartbeat so the console shows the
 * shop is writing. No send shortcut: a reply is rare enough that a stray ⌘/Ctrl+Enter costs more than
 * it saves (owner, 2026-12-21). A disabled «ارسال» says why in a tooltip.
 */
export function ThreadComposer({
    ticket,
    editorRef,
}: {
    ticket: SupportTicket;
    editorRef: RefObject<SupportEditorHandle | null>;
}) {
    const t = useTranslations("Support.thread.composer");
    const router = useRouter();
    const meta = useSupportMeta();
    const limits = meta.data?.limits;
    const types = limits?.attachment_types ?? DEFAULT_ATTACHMENT_LIMITS.types;
    const queue = useAttachmentQueue({
        maxFiles: limits?.attachments_per_message ?? DEFAULT_ATTACHMENT_LIMITS.maxFiles,
        maxBytes: limits?.attachment_max_bytes ?? DEFAULT_ATTACHMENT_LIMITS.maxBytes,
        types,
    });
    const pickers = useAttachmentPickers(queue, types);
    const reply = useReplySupportTicket(ticket.id);
    const followup = useFollowupSupportTicket(ticket.id);
    const beat = useSupportTypingBeat(ticket.id);
    const lastBeat = useRef(0);
    const [body, setBody] = useState("");
    const [error, setError] = useState<string | null>(null);
    const closed = ticket.status === "closed";
    const mode: "reply" | "followup" | null = ticket.can.reply ? "reply" : ticket.can.followup ? "followup" : null;
    if (mode === null && !closed) return null;
    const bodyMin = limits?.body_min ?? 10;
    const bodyMax = limits?.body_max ?? 10_000;
    const plain = lightMarkdownToText(body).trim();
    const pending = reply.isPending || followup.isPending;

    const send = async () => {
        setError(null);
        const text = body.trim();
        if (plain.length === 0 && queue.ids.length === 0) return;
        if (mode === "followup" && [...plain].length < bodyMin) {
            setError(t("tooShort", { count: bodyMin }));
            return;
        }
        if ([...text].length > bodyMax) {
            setError(t("tooLong", { count: bodyMax }));
            return;
        }
        if (queue.uploading) {
            setError(t("uploading"));
            return;
        }
        try {
            if (mode === "followup") {
                const created = await followup.mutateAsync({ body: text, attachment_ids: queue.ids });
                toast.add({ title: t("followupCreated"), timeout: 3000, data: { tone: "success" } });
                router.push(routes.support.detail.generate({ id: created.data.id }) as never);
            } else {
                await reply.mutateAsync({ body: text, attachment_ids: queue.ids });
            }
            setBody("");
            queue.clear();
        } catch (failure) {
            setError(proxyErrorStatus(failure) === 409 ? t("closedNow") : (proxyErrorMessage(failure) ?? t("failed")));
        }
    };

    /** At most one heartbeat per {@link TYPING_BEAT_MS}, so the console shows the shop is writing. */
    const typing = () => {
        const now = Date.now();
        if (mode === "reply" && now - lastBeat.current > TYPING_BEAT_MS) {
            lastBeat.current = now;
            beat();
        }
    };

    if (mode === null) {
        return <p className="rounded-lg bg-inset px-4 py-3 text-meta text-muted-foreground">{t("closedNoFollowup")}</p>;
    }

    return (
        <section
            aria-label={mode === "followup" ? t("followupLabel") : t("label")}
            className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3"
        >
            {mode === "reply" && ticket.status === "awaiting_you" ? <WaitingOnYou ticket={ticket} /> : null}
            {mode === "followup" ? <p className="text-meta text-muted-foreground">{t("followupHint")}</p> : null}
            {mode === "reply" && ticket.status === "solved" ? (
                <p className="text-meta text-muted-foreground">{t("reopenHint")}</p>
            ) : null}
            <AttachmentDropArea queue={queue} className="rounded-md">
                <LazySupportEditor
                    size="compact"
                    handleRef={editorRef}
                    value={body}
                    onChange={setBody}
                    onTyping={typing}
                    placeholder={mode === "followup" ? t("followupPlaceholder") : t("placeholder")}
                    label={mode === "followup" ? t("followupLabel") : t("label")}
                    onFiles={queue.add}
                    invalid={error !== null}
                    maxLength={bodyMax}
                    footer={queue.items.length > 0 ? <AttachmentTray queue={queue} /> : null}
                />
            </AttachmentDropArea>
            {pickers.inputs}
            {error ? (
                <p role="alert" className="text-danger text-meta">
                    {error}
                </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
                <Button size="xs" variant="ghost" onClick={pickers.chooseFile}>
                    <Paperclip className="size-3.5" aria-hidden="true" />
                    {t("attach")}
                </Button>
                <Button size="xs" variant="ghost" onClick={pickers.takePhoto} className="pointer-fine:hidden">
                    <Camera className="size-3.5" aria-hidden="true" />
                    {t("camera")}
                </Button>
                <SendButton
                    pending={pending}
                    disabledReason={plain.length === 0 && queue.ids.length === 0 ? t("emptyReason") : null}
                    onClick={() => void send()}
                >
                    {mode === "followup" ? t("sendFollowup") : t("send")}
                </SendButton>
            </div>
        </section>
    );
}

/** The reply's primary; while it cannot send, a tooltip on it says why (a disabled button gets no hover, so the span listens). */
function SendButton({
    pending,
    disabledReason,
    onClick,
    children,
}: {
    pending: boolean;
    disabledReason: string | null;
    onClick: () => void;
    children: ReactNode;
}) {
    const button = (
        <Button variant="primary" size="sm" isLoading={pending} disabled={disabledReason !== null} onClick={onClick}>
            <Send className="size-4 rtl:-scale-x-100" aria-hidden="true" />
            {children}
        </Button>
    );
    if (disabledReason === null) return <span className="ms-auto inline-flex">{button}</span>;
    return (
        <Tooltip>
            <TooltipTrigger render={<span className="ms-auto inline-flex" />}>{button}</TooltipTrigger>
            <TooltipContent>{disabledReason}</TooltipContent>
        </Tooltip>
    );
}

/**
 * «سارا منتظر پاسخ شماست»: while the ball is in the shop's court, a quiet line right above the reply
 * box says who is waiting, with their face, so the next step is never in doubt.
 */
function WaitingOnYou({ ticket }: { ticket: SupportTicket }) {
    const t = useTranslations("Support.thread.composer");
    const agent = [...ticket.messages].reverse().find((message) => message.author_kind === "operator")?.agent ?? ticket.assignee;
    const first = agent?.first_name ?? agent?.name ?? null;
    return (
        <div className="flex items-center gap-2.5 rounded-md bg-accent-subtle px-3 py-2">
            <AgentAvatar name={agent?.name} src={agent?.avatar_url} size="sm" />
            <p className="min-w-0 text-ui">
                <span className="font-medium text-accent-subtle-foreground">
                    {first ? t("waiting", { name: first }) : t("waitingTeam")}
                </span>
                <span className="text-muted-foreground max-sm:hidden"> · {t("waitingHint")}</span>
            </p>
        </div>
    );
}

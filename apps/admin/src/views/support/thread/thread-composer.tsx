"use client";

import { useTranslations } from "next-intl";
import { type KeyboardEvent, type RefObject, useRef, useState } from "react";

import { Button } from "#/components/ui/button";
import { Kbd } from "#/components/ui/kbd";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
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

/** At most one typing heartbeat per this many milliseconds. */
const TYPING_BEAT_MS = 4000;

/**
 * The reply box under the thread. A reply on a solved ticket reopens it (the hint says so first);
 * a closed ticket swaps it for «پیگیری جدید», which opens a linked follow-up and goes there. Paste,
 * drop and the file / camera buttons attach files; ⌘/Ctrl+Enter sends; typing sends a heartbeat so
 * the console shows the shop is writing.
 */
export function ThreadComposer({
    ticket,
    textareaRef,
}: {
    ticket: SupportTicket;
    textareaRef: RefObject<HTMLTextAreaElement | null>;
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
    const pending = reply.isPending || followup.isPending;

    const send = async () => {
        setError(null);
        const text = body.trim();
        if (text.length === 0 && queue.ids.length === 0) return;
        if (mode === "followup" && text.length < bodyMin) {
            setError(t("tooShort", { count: bodyMin }));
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

    const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            void send();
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
            {mode === "followup" ? <p className="text-meta text-muted-foreground">{t("followupHint")}</p> : null}
            {mode === "reply" && ticket.status === "solved" ? (
                <p className="text-meta text-muted-foreground">{t("reopenHint")}</p>
            ) : null}
            <AttachmentDropArea queue={queue} className="rounded-md">
                <Textarea
                    ref={textareaRef}
                    value={body}
                    rows={3}
                    maxLength={limits?.body_max ?? 10_000}
                    placeholder={mode === "followup" ? t("followupPlaceholder") : t("placeholder")}
                    aria-label={mode === "followup" ? t("followupLabel") : t("label")}
                    onPaste={queue.onPaste}
                    onKeyDown={onKeyDown}
                    onChange={(event) => {
                        setBody(event.target.value);
                        const now = Date.now();
                        if (mode === "reply" && now - lastBeat.current > TYPING_BEAT_MS) {
                            lastBeat.current = now;
                            beat();
                        }
                    }}
                    className="min-h-20 resize-y leading-7"
                />
            </AttachmentDropArea>
            {pickers.inputs}
            <AttachmentTray queue={queue} />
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
                <Button
                    variant="primary"
                    size="sm"
                    className="ms-auto"
                    isLoading={pending}
                    disabled={body.trim().length === 0 && queue.ids.length === 0}
                    onClick={() => void send()}
                    aria-keyshortcuts="Control+Enter Meta+Enter"
                >
                    <Send className="size-4 rtl:-scale-x-100" aria-hidden="true" />
                    {mode === "followup" ? t("sendFollowup") : t("send")}
                    <Kbd keys="Mod+Enter" size="sm" className="max-sm:hidden" />
                </Button>
            </div>
        </section>
    );
}

"use client";

import { SegmentedControl, SegmentedControlItem } from "@raayti/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { type KeyboardEvent, type RefObject, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";

import { localizedName } from "#/components/support/SupportParts";
import { Button, IconButton } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "#/components/ui/dropdown-menu";
import { Input } from "#/components/ui/input";
import { Spinner } from "#/components/ui/spinner";
import { Textarea } from "#/components/ui/textarea";
import { AtSign, ChevronDown, Paperclip, Send, StickyNote, TriangleAlert, Wand2, X } from "#/icons";
import { serverCode, serverErrorWithCode, serverMessage } from "#/lib/errors";
import { formatBytes, formatRelativeTime } from "#/lib/format";
import { useModKeyLabel } from "#/lib/platform";
import {
    useMacroPreview,
    useReplySupportTicket,
    useSupportCategories,
    useSupportMacros,
    useSupportOperators,
    useUploadSupportAttachment,
} from "#/lib/queries/support";
import { activeMentions, foldedMatch, insertMention, mentionQuery } from "#/lib/support";
import type { SupportAttachment, SupportMacroActions, SupportTicket } from "#/lib/types";
import { cn } from "#/lib/utils";

type SupportT = ReturnType<typeof useTranslations<"Support">>;

/** What the ticket page's shortcuts can ask of the composer. */
export interface ComposerHandle {
    focus: (mode: "public" | "internal") => void;
}

/** The send-with-status split, default first (`docs/support.md` §3 "Center bottom: composer"). */
const SEND_STATUSES = ["awaiting_customer", "solved", "on_hold"] as const;

interface PendingFile {
    key: string;
    name: string;
    size: number;
    attachment: SupportAttachment | null;
    error: string | null;
}

interface StaleInfo {
    latestId: number;
    author: string | null;
    at: string | null;
}

/**
 * The ticket's composer: a Reply / Note toggle (`R` / `N`; a note sits on the amber surface and is
 * never shown to the shop), `@mentions` of operators in notes, `/` on an empty draft opens the macro
 * picker (the macro's text is rendered for this ticket, its actions apply on send), attachments,
 * and the send button split by the status the ticket lands on. ⌘/Ctrl+Enter sends with the default.
 *
 * Collision guard: the composer remembers the newest public message the operator had seen when they
 * started typing and sends it as `last_seen_message_id`. A 409 `E_TICKET_STALE` keeps the draft and
 * offers «ارسال در هر صورت» or discarding it. The draft survives reloads in `sessionStorage`.
 */
export function TicketComposer({
    ticket,
    onTyping,
    onSent,
    handleRef,
}: {
    ticket: SupportTicket;
    onTyping: (visibility: "public" | "internal") => void;
    /** Called after a send lands, so the page stops announcing this operator as typing. */
    onSent?: () => void;
    handleRef: RefObject<ComposerHandle | null>;
}) {
    const t = useTranslations("Support");
    const locale = useLocale();
    const modKey = useModKeyLabel();
    const storageKey = `raayti-support-draft:${ticket.id}`;
    const [mode, setMode] = useState<"public" | "internal">("public");
    /** A draft left in this tab comes back. The composer only mounts once the ticket has loaded in the browser, so this never runs on the server. */
    const [draft, setDraft] = useState(() =>
        typeof window === "undefined" ? "" : (window.sessionStorage.getItem(storageKey) ?? ""),
    );
    const [seenId, setSeenId] = useState(ticket.latest_public_message_id);
    const [files, setFiles] = useState<PendingFile[]>([]);
    const [picked, setPicked] = useState<{ id: number; name: string }[]>([]);
    const [macro, setMacro] = useState<{ id: number; title: string; actions: SupportMacroActions } | null>(null);
    const [macroOpen, setMacroOpen] = useState(false);
    const [stale, setStale] = useState<StaleInfo | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [caret, setCaret] = useState(0);
    const [mentionIndex, setMentionIndex] = useState(0);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const reply = useReplySupportTicket(ticket.id);
    const upload = useUploadSupportAttachment(ticket.id);
    const operators = useSupportOperators();
    const closed = ticket.status === "closed";

    useImperativeHandle(handleRef, () => ({
        focus: (next) => {
            setMode(next);
            textareaRef.current?.focus();
        },
    }));

    useEffect(() => {
        if (draft) window.sessionStorage.setItem(storageKey, draft);
        else window.sessionStorage.removeItem(storageKey);
    }, [draft, storageKey]);

    /**
     * With nothing typed, the operator has "seen" whatever the poll shows; starting a draft pins the
     * newest reply seen at that moment, so a reply that lands while typing raises the banner.
     */
    const startDraft = () => {
        if (draft.trim() === "") setSeenId(ticket.latest_public_message_id);
    };

    const newerArrived = draft.trim() !== "" && ticket.latest_public_message_id > seenId;
    const mention = mode === "internal" ? mentionQuery(draft, caret) : null;
    const mentionOptions = useMemo(() => {
        if (!mention) return [];
        return (operators.data ?? []).filter((op) => foldedMatch(mention.query, op.name)).slice(0, 6);
    }, [mention, operators.data]);

    function reset() {
        setDraft("");
        setFiles([]);
        setPicked([]);
        setMacro(null);
        setStale(null);
        setError(null);
        window.sessionStorage.removeItem(storageKey);
    }

    function send(thenStatus: string | null, lastSeen: number = seenId) {
        const body = draft.trim();
        if (body === "" || reply.isPending) return;
        if (files.some((file) => file.attachment === null && file.error === null)) return;
        setError(null);
        reply.mutate(
            {
                body,
                visibility: mode,
                last_seen_message_id: mode === "public" ? lastSeen : null,
                then_status: mode === "public" ? thenStatus : null,
                mentions: mode === "internal" ? activeMentions(body, picked) : undefined,
                attachment_ids: files.flatMap((file) => (file.attachment ? [file.attachment.id] : [])),
                macro_id: macro?.id ?? null,
            },
            {
                onSuccess: () => {
                    reset();
                    onSent?.();
                },
                onError: (err) => {
                    const staleEntry = serverErrorWithCode(err, "E_TICKET_STALE");
                    if (staleEntry) {
                        setStale({
                            latestId: Number(staleEntry.latest_message_id),
                            author: typeof staleEntry.latest_author_name === "string" ? staleEntry.latest_author_name : null,
                            at: typeof staleEntry.latest_created_at === "string" ? staleEntry.latest_created_at : null,
                        });
                        return;
                    }
                    setError(serverMessage(err) ?? t("composer.failed"));
                },
            },
        );
    }

    function addFiles(list: FileList | null) {
        if (!list) return;
        for (const file of [...list].slice(0, Math.max(0, 5 - files.length))) {
            const key = `${file.name}-${file.size}-${Date.now()}-${Math.random()}`;
            setFiles((current) => [...current, { key, name: file.name, size: file.size, attachment: null, error: null }]);
            upload.mutate(file, {
                onSuccess: (attachment) => setFiles((current) => current.map((f) => (f.key === key ? { ...f, attachment } : f))),
                onError: (err) =>
                    setFiles((current) =>
                        current.map((f) =>
                            f.key === key
                                ? {
                                      ...f,
                                      error:
                                          serverCode(err) === "E_SUPPORT_STORAGE_UNAVAILABLE"
                                              ? t("composer.storageUnavailable")
                                              : (serverMessage(err) ?? t("composer.uploadFailed")),
                                  }
                                : f,
                        ),
                    ),
            });
        }
    }

    function pickMention(name: string, id: number) {
        if (!mention) return;
        const next = insertMention(draft, mention.start, caret, name);
        setDraft(next.text);
        setPicked((current) => (current.some((p) => p.id === id) ? current : [...current, { id, name }]));
        requestAnimationFrame(() => {
            textareaRef.current?.focus();
            textareaRef.current?.setSelectionRange(next.caret, next.caret);
            setCaret(next.caret);
        });
    }

    function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
        if (mentionOptions.length > 0) {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                const step = event.key === "ArrowDown" ? 1 : -1;
                setMentionIndex((i) => (i + step + mentionOptions.length) % mentionOptions.length);
                return;
            }
            if (event.key === "Enter" || event.key === "Tab") {
                event.preventDefault();
                const op = mentionOptions[Math.min(mentionIndex, mentionOptions.length - 1)];
                if (op) pickMention(op.name, op.id);
                return;
            }
        }
        if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
            event.preventDefault();
            send(mode === "public" ? (macro?.actions.status ?? "awaiting_customer") : null);
            return;
        }
        if (event.key === "/" && draft.trim() === "") {
            event.preventDefault();
            setMacroOpen(true);
        }
        if (event.key === "Escape") textareaRef.current?.blur();
    }

    const sending = reply.isPending;
    const uploading = files.some((file) => file.attachment === null && file.error === null);
    const canSend = draft.trim() !== "" && !sending && !uploading && !(mode === "public" && closed);
    const defaultStatus = macro?.actions.status ?? "awaiting_customer";

    return (
        <section
            aria-label={t("composer.label")}
            className={cn(
                "mission-panel flex flex-col gap-2 p-3 transition-colors",
                mode === "internal" && "border-warning-border bg-warning-subtle",
            )}
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
                <SegmentedControl aria-label={t("composer.mode")} value={mode} onValueChange={setMode}>
                    {(["public", "internal"] as const).map((value) => (
                        <SegmentedControlItem key={value} value={value} className="gap-1.5">
                            {value === "public" ? (
                                <Send className="size-3.5" aria-hidden="true" />
                            ) : (
                                <StickyNote className="size-3.5" aria-hidden="true" />
                            )}
                            {t(value === "public" ? "composer.reply" : "composer.note")}
                            <kbd className="font-mono text-[10px] text-muted-foreground">{value === "public" ? "R" : "N"}</kbd>
                        </SegmentedControlItem>
                    ))}
                </SegmentedControl>
                <div className="flex items-center gap-1">
                    <Button variant="ghost" size="sm" onClick={() => setMacroOpen(true)}>
                        <Wand2 className="size-4" aria-hidden="true" />
                        {t("composer.macros")}
                        <kbd className="font-mono text-[10px] text-muted-foreground">/</kbd>
                    </Button>
                    <IconButton
                        variant="ghost"
                        size="sm"
                        aria-label={t("composer.attach")}
                        title={t("composer.attach")}
                        disabled={files.length >= 5}
                        onClick={() => fileRef.current?.click()}
                    >
                        <Paperclip className="size-4" aria-hidden="true" />
                    </IconButton>
                    <input
                        ref={fileRef}
                        type="file"
                        multiple
                        hidden
                        onChange={(event) => {
                            addFiles(event.target.files);
                            event.target.value = "";
                        }}
                    />
                </div>
            </div>

            {mode === "internal" ? (
                <p className="flex items-center gap-1.5 text-warning text-xs">
                    <AtSign className="size-3.5" aria-hidden="true" />
                    {t("composer.noteHint")}
                </p>
            ) : null}

            {newerArrived && !stale ? (
                <output className="flex flex-wrap items-center gap-2 rounded-md bg-info-subtle px-2.5 py-1.5 text-info text-xs">
                    {t("composer.newerArrived")}
                    <Button size="xs" variant="ghost" onClick={() => setSeenId(ticket.latest_public_message_id)}>
                        {t("composer.markSeen")}
                    </Button>
                </output>
            ) : null}

            {stale ? (
                <div
                    role="alert"
                    className="flex flex-col gap-2 rounded-md border border-warning-border bg-warning-subtle px-3 py-2 text-sm"
                >
                    <span className="flex items-center gap-1.5 font-medium text-warning">
                        <TriangleAlert className="size-4" aria-hidden="true" />
                        {t("composer.stale", {
                            name: stale.author ?? t("composer.someone"),
                            when: stale.at ? formatRelativeTime(stale.at, locale) : "",
                        })}
                    </span>
                    <span className="flex flex-wrap gap-2">
                        <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                                setSeenId(stale.latestId);
                                setStale(null);
                                send(defaultStatus, stale.latestId);
                            }}
                        >
                            {t("composer.sendAnyway")}
                        </Button>
                        <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                                setSeenId(stale.latestId);
                                setStale(null);
                            }}
                        >
                            {t("composer.keepEditing")}
                        </Button>
                        <Button size="sm" variant="ghost" tone="danger" onClick={reset}>
                            {t("composer.discard")}
                        </Button>
                    </span>
                </div>
            ) : null}

            <div className="relative">
                <Textarea
                    ref={textareaRef}
                    dir="auto"
                    value={draft}
                    rows={5}
                    maxLength={10_000}
                    disabled={mode === "public" && closed}
                    placeholder={
                        mode === "public"
                            ? closed
                                ? t("composer.closed")
                                : t("composer.replyPlaceholder")
                            : t("composer.notePlaceholder")
                    }
                    aria-label={t(mode === "public" ? "composer.reply" : "composer.note")}
                    onChange={(event) => {
                        startDraft();
                        setDraft(event.target.value);
                        setCaret(event.target.selectionStart);
                        setMentionIndex(0);
                        onTyping(mode);
                    }}
                    onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
                    onKeyDown={onKeyDown}
                    className={cn("min-h-28 resize-y bg-card", mode === "internal" && "border-warning-border")}
                />
                {mentionOptions.length > 0 ? (
                    <ul
                        aria-label={t("composer.mentionList")}
                        className="absolute inset-x-2 bottom-full z-10 mb-1 max-h-48 overflow-auto rounded-md border border-border bg-popover p-1 shadow-md"
                    >
                        {mentionOptions.map((op, index) => (
                            <li key={op.id}>
                                <button
                                    type="button"
                                    tabIndex={-1}
                                    aria-current={index === mentionIndex || undefined}
                                    onMouseDown={(event) => {
                                        event.preventDefault();
                                        pickMention(op.name, op.id);
                                    }}
                                    className={cn(
                                        "flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-start text-sm",
                                        index === mentionIndex ? "bg-accent" : "hover:bg-accent",
                                    )}
                                >
                                    <bdi dir="auto">{op.name}</bdi>
                                    {op.away ? <span className="text-muted-foreground text-xs">{t("composer.away")}</span> : null}
                                </button>
                            </li>
                        ))}
                    </ul>
                ) : null}
            </div>

            {macro ? (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1 rounded-md bg-accent-subtle px-2 py-0.5 text-accent-subtle-foreground">
                        <Wand2 className="size-3" aria-hidden="true" />
                        {macro.title}
                    </span>
                    <span className="text-muted-foreground">{macroActionsText(macro.actions, t)}</span>
                    <IconButton variant="ghost" size="xs" aria-label={t("composer.removeMacro")} onClick={() => setMacro(null)}>
                        <X className="size-3" aria-hidden="true" />
                    </IconButton>
                </div>
            ) : null}

            {files.length > 0 ? (
                <ul className="flex flex-wrap gap-2">
                    {files.map((file) => (
                        <li
                            key={file.key}
                            className={cn(
                                "inline-flex max-w-64 items-center gap-1.5 rounded-md border px-2 py-1 text-xs",
                                file.error ? "border-danger-border bg-danger-subtle text-danger" : "border-border bg-card",
                            )}
                            title={file.error ?? undefined}
                        >
                            {file.attachment === null && file.error === null ? (
                                <Spinner size="xs" />
                            ) : (
                                <Paperclip className="size-3" aria-hidden="true" />
                            )}
                            <bdi dir="auto" className="truncate">
                                {file.name}
                            </bdi>
                            <span className="shrink-0 text-muted-foreground">{file.error ?? formatBytes(file.size, locale)}</span>
                            <button
                                type="button"
                                aria-label={t("composer.removeFile", { name: file.name })}
                                onClick={() => setFiles((current) => current.filter((f) => f.key !== file.key))}
                                className="rounded-sm text-muted-foreground hover:text-foreground"
                            >
                                <X className="size-3" aria-hidden="true" />
                            </button>
                        </li>
                    ))}
                </ul>
            ) : null}

            {error ? (
                <p role="alert" className="text-danger text-xs">
                    {error}
                </p>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-muted-foreground text-xs">{t("composer.markdownHint", { mod: modKey })}</span>
                {mode === "public" ? (
                    <div className="inline-flex">
                        <Button
                            variant="primary"
                            disabled={!canSend}
                            onClick={() => send(defaultStatus)}
                            className="rounded-e-none"
                        >
                            {sending ? <Spinner size="sm" /> : <Send className="size-4" aria-hidden="true" />}
                            {t(`composer.sendAs.${defaultStatus}` as never)}
                        </Button>
                        <DropdownMenu>
                            <DropdownMenuTrigger
                                disabled={!canSend}
                                render={
                                    <Button
                                        variant="primary"
                                        aria-label={t("composer.sendOptions")}
                                        className="ms-px rounded-s-none px-2"
                                    >
                                        <ChevronDown className="size-4" aria-hidden="true" />
                                    </Button>
                                }
                            />
                            <DropdownMenuContent align="end">
                                {SEND_STATUSES.map((status) => (
                                    <DropdownMenuItem key={status} onClick={() => send(status)}>
                                        {t(`composer.sendAs.${status}`)}
                                    </DropdownMenuItem>
                                ))}
                                <DropdownMenuItem onClick={() => send("open")}>{t("composer.sendAs.open")}</DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                ) : (
                    // oxlint-disable-next-line raayti/single-primary-action -- the note button replaces the split send button in internal mode; the two never render together
                    <Button variant="primary" disabled={!canSend} onClick={() => send(null)}>
                        {sending ? <Spinner size="sm" /> : <StickyNote className="size-4" aria-hidden="true" />}
                        {t("composer.addNote")}
                    </Button>
                )}
            </div>

            <MacroPicker
                open={macroOpen}
                onOpenChange={setMacroOpen}
                ticketId={ticket.id}
                categoryKey={ticket.category_key}
                onPick={(preview, title) => {
                    startDraft();
                    setDraft((current) => (current.trim() === "" ? preview.body : `${current.trimEnd()}\n\n${preview.body}`));
                    setMacro({ id: preview.macro_id, title, actions: preview.actions });
                    setMode("public");
                    requestAnimationFrame(() => textareaRef.current?.focus());
                }}
                t={t}
                locale={locale}
            />
        </section>
    );
}

/** «وضعیت: حل‌شده · برچسب: …» — what a macro will also do when the reply goes out. */
function macroActionsText(actions: SupportMacroActions, t: SupportT): string {
    const parts: string[] = [];
    if (actions.status) parts.push(t("macro.setsStatus", { status: t(`status.${actions.status}`) }));
    if (actions.priority) parts.push(t("macro.setsPriority", { priority: t(`priority.${actions.priority}`) }));
    if (actions.tags?.length) parts.push(t("macro.addsTags", { tags: actions.tags.join("، ") }));
    if (actions.team) parts.push(t("macro.setsTeam", { team: actions.team }));
    return parts.join(" · ");
}

/**
 * The macro picker: search over title and text, the ticket's topic first, then the rest grouped by
 * topic, with usage counts. Picking one renders it for this ticket on the server (variables filled
 * with fallbacks) and drops it into the draft.
 */
function MacroPicker({
    open,
    onOpenChange,
    ticketId,
    categoryKey,
    onPick,
    t,
    locale,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    ticketId: number;
    categoryKey: string;
    onPick: (preview: { macro_id: number; body: string; actions: SupportMacroActions }, title: string) => void;
    t: SupportT;
    locale: string;
}) {
    const macros = useSupportMacros();
    const categories = useSupportCategories();
    const preview = useMacroPreview(ticketId);
    const [q, setQ] = useState("");
    const names = new Map((categories.data ?? []).map((c) => [c.key, localizedName(c.name, locale, c.key)]));
    const rows = (macros.data ?? []).filter((m) => m.active && foldedMatch(q, m.title, m.body));
    const groups = new Map<string, typeof rows>();
    for (const row of [...rows].sort((a, b) => Number(b.category_key === categoryKey) - Number(a.category_key === categoryKey))) {
        const key = row.category_key ?? "";
        groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    return (
        <Dialog open={open} onOpenChange={onOpenChange} title={t("macro.pickTitle")} size="lg">
            <div className="flex flex-col gap-3">
                <Input
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder={t("macro.search")}
                    aria-label={t("macro.search")}
                />
                <div className="flex max-h-[55vh] flex-col gap-3 overflow-auto">
                    {rows.length === 0 ? (
                        <p className="py-6 text-center text-muted-foreground text-sm">{t("macro.none")}</p>
                    ) : null}
                    {[...groups.entries()].map(([key, items]) => (
                        <div key={key || "general"} className="flex flex-col gap-1">
                            <h3 className="font-medium text-muted-foreground text-xs">
                                {key ? (names.get(key) ?? key) : t("macro.general")}
                            </h3>
                            {items.map((macro) => (
                                <button
                                    key={macro.id}
                                    type="button"
                                    disabled={preview.isPending}
                                    onClick={() =>
                                        preview.mutate(macro.id, {
                                            onSuccess: (result) => {
                                                onPick(result, macro.title);
                                                onOpenChange(false);
                                                setQ("");
                                            },
                                        })
                                    }
                                    className="flex flex-col items-start gap-0.5 rounded-md border border-border-subtle px-3 py-2 text-start outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                    <span className="flex w-full items-center justify-between gap-2 text-sm">
                                        <span className="font-medium">{macro.title}</span>
                                        <span className="text-muted-foreground text-xs">
                                            {t("macro.uses", { n: macro.usage_count })}
                                            {macro.shared ? "" : ` · ${t("macro.personal")}`}
                                        </span>
                                    </span>
                                    <span dir="auto" className="line-clamp-2 text-muted-foreground text-xs">
                                        {macro.body}
                                    </span>
                                </button>
                            ))}
                        </div>
                    ))}
                </div>
            </div>
        </Dialog>
    );
}

"use client";

import { Eye, Hand, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { useAnnounce } from "../a11y/announcer";
import { useEditor, useEditorStore } from "../state/context";
import { Button, Dialog, useToast } from "../ui";
import { relativeTime } from "../versions-ui/versions-sheet";

/**
 * The soft lock, from the merchant's side. Opened while someone else edits: a calm banner
 * ("Mina is editing; you can look around") with "take over" behind a confirmation that explains
 * what happens to the other person. Taken over from: a dialog (announced assertively) saying who
 * took it and that the unsaved step stayed in the history, with "take it back" or "just look".
 * Stale reloads and an ended session show as notices.
 */
export function LockBanner() {
    const t = useTranslations("composer.editor.lock");
    const locale = useLocale();
    const lock = useEditor((s) => s.lock);
    const [confirming, setConfirming] = useState(false);
    /** One clock per mount (render stays pure); the banner mounts when the lock is refused. */
    const [now] = useState(() => Date.now());
    if ((lock.held && !lock.lost) || !lock.holder) return null;
    const name = lock.holder.name;
    const mine = lock.holder.mine;
    const recent = lock.holder.since ? now - Date.parse(lock.holder.since) < 60_000 : false;
    let readOnlyText = t("readOnlyAnonymous");
    if (mine) readOnlyText = t("readOnlySelf");
    else if (name) readOnlyText = t("readOnly", { name });
    return (
        <>
            <output
                data-testid="composer-lock-banner"
                className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-warning/40 bg-warning-soft px-3 py-2 text-body-sm text-warning-ink motion-panel"
            >
                <Eye aria-hidden="true" className="size-4 shrink-0" />
                <span className="min-w-0 flex-1">
                    {readOnlyText}
                    {lock.holder.since && !mine ? (
                        <span className="ms-1 opacity-75">
                            ({recent ? t("sinceJustNow") : t("since", { time: relativeTime(lock.holder.since, locale) })})
                        </span>
                    ) : null}
                </span>
                <Button
                    size="sm"
                    variant="outline"
                    className="border-warning/50"
                    iconStart={<Hand aria-hidden="true" className="size-4" />}
                    onClick={() => setConfirming(true)}
                    data-testid="composer-take-over"
                >
                    {mine ? t("editHere") : t("takeOver")}
                </Button>
            </output>
            <TakeOverDialog open={confirming} onOpenChange={setConfirming} name={name} mine={mine} />
        </>
    );
}

function TakeOverDialog({
    open,
    onOpenChange,
    name,
    mine,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    name: string;
    mine: boolean;
}) {
    const t = useTranslations("composer.editor");
    const store = useEditorStore();
    const announce = useAnnounce();
    const [busy, setBusy] = useState(false);
    const take = async () => {
        setBusy(true);
        await store.takeOver();
        setBusy(false);
        onOpenChange(false);
        if (store.getState().lock.held) announce(t("announce.tookOver"));
    };
    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
            title={mine ? t("lock.editHereTitle") : t("lock.takeOverTitle")}
            size="sm"
            footer={
                <div className="flex justify-end gap-2">
                    <Button variant="ghost" onClick={() => onOpenChange(false)}>
                        {t("lock.cancel")}
                    </Button>
                    <Button loading={busy} onClick={() => void take()} data-testid="composer-take-over-confirm">
                        {t("lock.takeOverConfirm")}
                    </Button>
                </div>
            }
        >
            <p className="text-body leading-7">{mine ? t("lock.editHereBody") : t("lock.takeOverBody", { name: name || "—" })}</p>
        </Dialog>
    );
}

/** The dialog the previous editor sees once someone took the lock. */
export function LockLostDialog() {
    const t = useTranslations("composer.editor");
    const store = useEditorStore();
    const announce = useAnnounce();
    const lost = useEditor((s) => s.lock.lost);
    const name = useEditor((s) => s.lock.holder?.name ?? "");
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const seen = useRef(false);
    const stayRef = useRef<HTMLButtonElement | null>(null);

    useEffect(() => {
        if (lost && !seen.current) {
            seen.current = true;
            setOpen(true);
            announce(t("announce.lockLost", { name: name || "—" }), { urgent: true });
        }
        if (!lost) seen.current = false;
    }, [lost, name, announce, t]);

    const takeBack = async () => {
        setBusy(true);
        await store.takeOver();
        setBusy(false);
        setOpen(false);
        if (store.getState().lock.held) announce(t("announce.tookOver"));
    };

    return (
        <Dialog
            open={open}
            onOpenChange={setOpen}
            title={name ? t("lock.lostTitle", { name }) : t("lock.lostTitleAnonymous")}
            size="sm"
            initialFocus={stayRef}
            footer={
                <div className="flex justify-end gap-2">
                    <Button ref={stayRef} variant="ghost" onClick={() => setOpen(false)}>
                        {t("lock.stay")}
                    </Button>
                    <Button loading={busy} onClick={() => void takeBack()} data-testid="composer-take-back">
                        {t("lock.takeBack")}
                    </Button>
                </div>
            }
        >
            <p className="text-body leading-7" data-testid="composer-lock-lost">
                {t("lock.lostBody")}
            </p>
        </Dialog>
    );
}

/** One-off notices from the store: a stale reload (toast), an ended session (a banner that stays). */
export function Notices() {
    const t = useTranslations("composer.editor.notice");
    const store = useEditorStore();
    const toast = useToast();
    const notice = useEditor((s) => s.notice);

    useEffect(() => {
        if (notice?.kind !== "stale" && notice?.kind !== "published") return;
        if (notice.kind === "stale") toast({ tone: "info", title: t("stale"), timeout: 6000 });
        store.clearNotice();
    }, [notice, store, toast, t]);

    if (notice?.kind !== "error") return null;
    return (
        <div
            role="alert"
            className="flex items-center gap-3 border-b border-danger/40 bg-danger-soft px-3 py-2 text-body-sm text-danger-ink"
        >
            <span className="flex-1">{notice.params?.code === "E_UNSAVED_CHANGES" ? t("unsaved") : t("error")}</span>
            <button
                type="button"
                aria-label={t("dismiss")}
                onClick={() => store.clearNotice()}
                className="grid size-7 place-items-center rounded-full hover:bg-danger/10"
            >
                <X aria-hidden="true" className="size-4" />
            </button>
        </div>
    );
}

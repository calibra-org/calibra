"use client";

import { Eye, RotateCcw, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { useAnnounce } from "../a11y/announcer";
import { useEditorUi } from "../panels/editor-ui";
import { useEditor, useEditorStore } from "../state/context";
import { Button, cn, Spinner, useToast } from "../ui";

/**
 * A read-only look at a published version: the real page rendered from that version
 * (`?_cmp=frame&_cmpv=<id>`, resolved server-side with the editor session) in place of the canvas,
 * under a bar that says which version it is, with "back to editing" and "restore this version".
 * Nothing on it is editable; the draft is untouched until the merchant restores.
 */
export function VersionPreview({ src }: { src: string }) {
    const t = useTranslations("composer.editor.versions");
    const ui = useEditorUi();
    const store = useEditorStore();
    const announce = useAnnounce();
    const toast = useToast();
    const device = useEditor((s) => s.device);
    const writable = useEditor((s) => s.lock.held && !s.lock.lost);
    const dirty = useEditor((s) => s.hasUnpublished || s.saveState !== "saved");
    /** A content page's version previews the page's body (`_cmpt=page`), the design staying the draft. */
    const pageVersion = useEditor((s) => s.pageTarget !== null);
    const [loaded, setLoaded] = useState(false);
    const [confirming, setConfirming] = useState(false);
    const [restoring, setRestoring] = useState(false);
    const version = ui.previewVersion;
    if (!version) return null;
    const join = src.includes("?") ? "&" : "?";

    const restore = async () => {
        if (!confirming) {
            setConfirming(true);
            return;
        }
        setRestoring(true);
        const ok = await store.restore(version.id);
        setRestoring(false);
        if (!ok) {
            toast({ tone: "error", title: t("failed") });
            return;
        }
        const number = store.getState().publishedVersion?.number ?? 0;
        announce(t("restored", { number }));
        toast({ tone: "success", title: t("restored", { number }) });
        ui.setPreviewVersion(null);
    };

    return (
        <div className="flex min-h-0 flex-1 flex-col bg-muted" data-testid="composer-version-preview">
            <output className="flex flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-2 text-body-sm">
                <Eye aria-hidden="true" className="size-4 text-accent-ink" />
                <span className="min-w-0 flex-1 font-medium">{t("previewing", { number: version.number })}</span>
                {confirming && dirty ? (
                    <span className="basis-full text-caption text-warning-ink">{t("discardsDraft")}</span>
                ) : null}
                {writable && !version.current ? (
                    <Button
                        size="sm"
                        variant={confirming ? "primary" : "outline"}
                        loading={restoring}
                        iconStart={<RotateCcw aria-hidden="true" className="size-3.5" />}
                        onClick={() => void restore()}
                        data-testid="composer-version-preview-restore"
                    >
                        {confirming ? t("restoreConfirm") : t("restore")}
                    </Button>
                ) : null}
                <Button
                    size="sm"
                    variant="ghost"
                    iconStart={<X aria-hidden="true" className="size-3.5" />}
                    onClick={() => ui.setPreviewVersion(null)}
                    data-testid="composer-version-preview-close"
                >
                    {t("backToEditing")}
                </Button>
            </output>
            <div className={cn("relative min-h-0 flex-1", device === "mobile" ? "px-4 py-5" : "p-3")}>
                <iframe
                    key={version.id}
                    src={`${src}${join}_cmpv=${version.id}${pageVersion ? "&_cmpt=page" : ""}`}
                    title={t("previewing", { number: version.number })}
                    onLoad={() => setLoaded(true)}
                    className={cn(
                        "mx-auto block h-full border-0 bg-surface",
                        device === "mobile"
                            ? "w-[390px] max-w-full rounded-[2.25rem] ring-[10px] ring-foreground"
                            : "w-full rounded-card ring-1 ring-border",
                    )}
                />
                {!loaded ? (
                    <div className="absolute inset-0 grid place-items-center text-body-sm text-muted-foreground">
                        <Spinner className="size-5" />
                    </div>
                ) : null}
            </div>
        </div>
    );
}

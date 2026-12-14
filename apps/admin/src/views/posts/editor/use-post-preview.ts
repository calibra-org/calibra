"use client";

import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";

import { toast } from "#/components/ui/toast";
import { postErrorCode, postErrorMessage } from "#/lib/posts/post-helpers";
import { usePostPreviewToken } from "#/lib/queries/posts";

/** A tab opened on the click, before any await, so the browser never blocks it as a popup. */
interface ReservedTab {
    go: (url: string) => void;
    close: () => void;
}

/**
 * Opens `about:blank` while the click's activation is fresh and cuts it from this window
 * (`opener = null`) before anything loads in it. `null` when the browser blocked it.
 */
export function reservePreviewTab(): ReservedTab | null {
    const tab = window.open("about:blank", "_blank");
    if (tab === null) return null;
    tab.opener = null;
    return {
        go: (url) => {
            tab.location.href = url;
        },
        close: () => tab.close(),
    };
}

/**
 * «پیش‌نمایش» (blog spec §5.3): saves the draft, mints a fresh 30-minute link and opens the
 * storefront's preview of the draft in a new tab (never an iframe: the storefront refuses to be
 * framed by the dashboard). Each click mints a new link. Without the storefront secret the API
 * answers `E_POST_PREVIEW_UNAVAILABLE` and the tab closes with a note.
 */
export function usePostPreview(postId: number, flush: () => Promise<boolean>) {
    const { open: openPost, busy } = usePostPreviewOpener();
    const open = useCallback(() => openPost(postId, flush), [openPost, postId, flush]);
    return { open, busy };
}

/** Nothing to save first (the posts list: a row has no unsaved draft in this window). */
const NOTHING_TO_FLUSH = async () => true;

/**
 * The preview opener without a bound post, for the posts list's «پیش‌نمایش» row action:
 * `open(postId, flush?)` flushes (when given), mints and opens the tab like the editor's button.
 */
export function usePostPreviewOpener() {
    const t = useTranslations("PostEditor.preview");
    const { mutateAsync: mint } = usePostPreviewToken();
    const [busy, setBusy] = useState(false);

    const open = useCallback(
        async (postId: number, flush: () => Promise<boolean> = NOTHING_TO_FLUSH) => {
            const tab = reservePreviewTab();
            setBusy(true);
            try {
                if (!(await flush())) {
                    tab?.close();
                    toast.add({ title: t("flushFailed"), timeout: 5000, data: { tone: "error" } });
                    return;
                }
                const { url } = await mint(postId);
                if (tab !== null) tab.go(url);
                else window.open(url, "_blank", "noopener,noreferrer");
            } catch (error) {
                tab?.close();
                const unavailable = postErrorCode(error) === "E_POST_PREVIEW_UNAVAILABLE";
                toast.add({
                    title: unavailable ? t("unavailable") : t("failed"),
                    description: unavailable ? t("unavailableHint") : postErrorMessage(error),
                    timeout: 6000,
                    data: { tone: unavailable ? "warning" : "error" },
                });
            } finally {
                setBusy(false);
            }
        },
        [mint, t],
    );

    return { open, busy };
}

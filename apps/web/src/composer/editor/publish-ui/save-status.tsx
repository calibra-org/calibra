"use client";

import { Check, CircleDot, CloudOff, Eye } from "lucide-react";
import { useTranslations } from "next-intl";

import { useEditor, useEditorStore } from "../state/context";
import type { SaveState } from "../state/store";
import { cn, Spinner } from "../ui";

/**
 * The autosave pill: what the merchant needs to know right now. Saving shows a spinner, a failed
 * save offers "retry" (the store also retries on its own with backoff), and once saved it says
 * whether the draft still has unpublished changes.
 */
type Status = "saving" | "error" | "unpublished" | "published" | "readOnly";

export function saveStatus(saveState: SaveState, hasUnpublished: boolean, writable: boolean): Status {
    if (!writable) return "readOnly";
    if (saveState === "saving" || saveState === "dirty") return "saving";
    if (saveState === "error") return "error";
    return hasUnpublished ? "unpublished" : "published";
}

export function SaveStatus() {
    const t = useTranslations("composer.editor.save");
    const store = useEditorStore();
    const saveState = useEditor((s) => s.saveState);
    const hasUnpublished = useEditor((s) => s.hasUnpublished);
    const writable = useEditor((s) => s.lock.held && !s.lock.lost);
    const status = saveStatus(saveState, hasUnpublished, writable);
    const text = {
        saving: t("saving"),
        error: t("error"),
        unpublished: t("unpublished"),
        published: t("published"),
        readOnly: t("readOnly"),
    }[status];

    return (
        <output
            aria-live="polite"
            data-testid="composer-save-status"
            data-state={saveState}
            className={cn(
                "inline-flex h-7 max-w-full items-center gap-1.5 rounded-pill px-2.5 text-caption font-medium whitespace-nowrap transition-colors",
                status === "error" && "bg-danger-soft text-danger-ink",
                status === "saving" && "bg-muted text-muted-foreground",
                status === "unpublished" && "bg-warning-soft text-warning-ink",
                status === "published" && "bg-success-soft text-success-ink",
                status === "readOnly" && "bg-muted text-muted-foreground",
            )}
        >
            {status === "saving" ? <Spinner className="size-3" /> : null}
            {status === "error" ? <CloudOff aria-hidden="true" className="size-3.5" /> : null}
            {status === "unpublished" ? <CircleDot aria-hidden="true" className="size-3.5" /> : null}
            {status === "published" ? <Check aria-hidden="true" className="size-3.5" /> : null}
            {status === "readOnly" ? <Eye aria-hidden="true" className="size-3.5" /> : null}
            <span className="truncate">{text}</span>
            {status === "error" ? (
                <button type="button" onClick={() => void store.flush()} className="font-bold underline underline-offset-2">
                    {t("retry")}
                </button>
            ) : null}
        </output>
    );
}

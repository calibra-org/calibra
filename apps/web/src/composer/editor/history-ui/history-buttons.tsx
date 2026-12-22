"use client";

import { Redo2, Undo2 } from "lucide-react";
import { useTranslations } from "next-intl";

import { useAnnounce } from "../a11y/announcer";
import { Blocked, BLOCKED, useReadOnlyReason } from "../a11y/blocked";
import { useEditor, useEditorStore } from "../state/context";
import { cn, iconButtonClasses } from "../ui";

/** The labels of the next undo / redo steps, for tooltips and announcements. */
export function useHistoryLabels() {
    const undo = useEditor((s) => s.history.past.at(-1)?.label ?? null);
    const redo = useEditor((s) => s.history.future[0]?.label ?? null);
    return { undo, redo };
}

/** Undo / redo as one operation each, with the step's label read out ("Undone: move Best sellers"). */
export function useHistoryActions() {
    const store = useEditorStore();
    const announce = useAnnounce();
    const t = useTranslations("composer.editor");
    const label = (raw: string) => (raw === "unsaved" ? t("history.unsaved") : raw === "discard" ? t("history.discard") : raw);
    return {
        undo() {
            const step = store.getState().history.past.at(-1);
            if (!step || !store.getState().lock.held) {
                announce(t("announce.nothingToUndo"));
                return;
            }
            store.undo();
            announce(t("announce.undone", { label: label(step.label) }));
        },
        redo() {
            const step = store.getState().history.future[0];
            if (!step || !store.getState().lock.held) {
                announce(t("announce.nothingToRedo"));
                return;
            }
            store.redo();
            announce(t("announce.redone", { label: label(step.label) }));
        },
        label,
    };
}

export function HistoryButtons() {
    const t = useTranslations("composer.shell");
    const announce = useTranslations("composer.editor.announce");
    const readOnly = useReadOnlyReason();
    const labels = useHistoryLabels();
    const actions = useHistoryActions();
    const mod = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";
    const undoBlocked = readOnly ?? (labels.undo === null ? announce("nothingToUndo") : null);
    const redoBlocked = readOnly ?? (labels.redo === null ? announce("nothingToRedo") : null);
    return (
        <div className="flex items-center">
            <Blocked
                reason={undoBlocked}
                label={labels.undo ? `${t("undo")}: ${actions.label(labels.undo)} (${mod}+Z)` : `${t("undo")} (${mod}+Z)`}
            >
                <button
                    type="button"
                    aria-label={t("undo")}
                    aria-keyshortcuts="Control+Z Meta+Z"
                    aria-disabled={undoBlocked !== null || undefined}
                    onClick={() => undoBlocked === null && actions.undo()}
                    data-testid="composer-undo"
                    className={iconButtonClasses({ size: "sm", className: cn(BLOCKED, "aria-disabled:opacity-35") })}
                >
                    <Undo2 aria-hidden="true" className="size-4 rtl:-scale-x-100" />
                </button>
            </Blocked>
            <Blocked
                reason={redoBlocked}
                label={labels.redo ? `${t("redo")}: ${actions.label(labels.redo)} (${mod}+⇧+Z)` : `${t("redo")} (${mod}+⇧+Z)`}
            >
                <button
                    type="button"
                    aria-label={t("redo")}
                    aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
                    aria-disabled={redoBlocked !== null || undefined}
                    onClick={() => redoBlocked === null && actions.redo()}
                    data-testid="composer-redo"
                    className={iconButtonClasses({ size: "sm", className: cn(BLOCKED, "aria-disabled:opacity-35") })}
                >
                    <Redo2 aria-hidden="true" className="size-4 rtl:-scale-x-100" />
                </button>
            </Blocked>
        </div>
    );
}

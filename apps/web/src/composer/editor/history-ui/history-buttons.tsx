"use client";

import { Redo2, Undo2 } from "lucide-react";
import { useTranslations } from "next-intl";

import { useAnnounce } from "../a11y/announcer";
import { useEditor, useEditorStore } from "../state/context";
import { iconButtonClasses, Tooltip } from "../ui";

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
    const writable = useEditor((s) => s.lock.held && !s.lock.lost);
    const labels = useHistoryLabels();
    const actions = useHistoryActions();
    const mod = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";
    const canUndo = writable && labels.undo !== null;
    const canRedo = writable && labels.redo !== null;
    return (
        <div className="flex items-center">
            <Tooltip
                content={
                    canUndo && labels.undo ? `${t("undo")}: ${actions.label(labels.undo)} (${mod}+Z)` : `${t("undo")} (${mod}+Z)`
                }
                side="bottom"
            >
                <button
                    type="button"
                    aria-label={t("undo")}
                    aria-keyshortcuts="Control+Z Meta+Z"
                    disabled={!canUndo}
                    onClick={actions.undo}
                    data-testid="composer-undo"
                    className={iconButtonClasses({ size: "sm", className: "disabled:opacity-35" })}
                >
                    <Undo2 aria-hidden="true" className="size-4 rtl:-scale-x-100" />
                </button>
            </Tooltip>
            <Tooltip
                content={
                    canRedo && labels.redo
                        ? `${t("redo")}: ${actions.label(labels.redo)} (${mod}+⇧+Z)`
                        : `${t("redo")} (${mod}+⇧+Z)`
                }
                side="bottom"
            >
                <button
                    type="button"
                    aria-label={t("redo")}
                    aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
                    disabled={!canRedo}
                    onClick={actions.redo}
                    data-testid="composer-redo"
                    className={iconButtonClasses({ size: "sm", className: "disabled:opacity-35" })}
                >
                    <Redo2 aria-hidden="true" className="size-4 rtl:-scale-x-100" />
                </button>
            </Tooltip>
        </div>
    );
}

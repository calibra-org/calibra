"use client";

import { findSection, pageView } from "@calibra/composer";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef } from "react";

import { restoreFocusTo } from "../a11y/focus";
import { stepForArrow } from "../canvas/flow";
import { useHistoryActions } from "../history-ui/history-buttons";
import { useEditorUi } from "../panels/editor-ui";
import { useEditorStore } from "../state/context";
import type { EditorStore } from "../state/store";
import { useSectionCommands } from "../toolbar/use-section-commands";
import { Dialog } from "../ui";

import { isGalleryTarget, isTypingTarget, shortcutFor } from "./keys";

/**
 * Alt+← / Alt+→ on the selection: a one-step move towards its neighbour that way when the page lays
 * its zone out side by side there (RTL-aware: in a Persian page "next" is to the left), else
 * nothing. Read from the boxes the frame last reported, like the canvas's own arrows.
 */
function sidewaysStep(store: EditorStore, id: string, arrow: "left" | "right"): -1 | 1 | null {
    const { doc, page } = store.getState();
    const located = findSection(doc, page, id);
    if (!located) return null;
    const rects = new Map(store.frame.rects().map((rect) => [rect.id, rect]));
    const boxes = (pageView(doc, page)?.zones[located.zone] ?? []).map((section) => rects.get(section.id) ?? null);
    return stepForArrow(boxes, located.index, store.frame.rtl(), arrow);
}

/**
 * Installs the editor's global shortcuts on the shell window and returns the same handler for the
 * canvas frame's window (keys pressed while the page has focus work too). A key a focused control
 * already handled (`defaultPrevented`, e.g. an outline row's own Delete) is left alone.
 */
export function useShortcuts(): (event: KeyboardEvent) => void {
    const store = useEditorStore();
    const ui = useEditorUi();
    const history = useHistoryActions();
    const commands = useSectionCommands();
    const latest = useRef({ ui, history, commands });
    useEffect(() => {
        latest.current = { ui, history, commands };
    }, [ui, history, commands]);

    const handle = useCallback(
        (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.isComposing) return;
            const command = shortcutFor({
                key: event.key,
                ctrlKey: event.ctrlKey,
                metaKey: event.metaKey,
                shiftKey: event.shiftKey,
                altKey: event.altKey,
                typing: isTypingTarget(event.target),
                inGallery: isGalleryTarget(event.target),
            });
            if (!command) return;
            const { ui: chrome, history: steps, commands: run } = latest.current;
            const selection = store.getState().selection;
            switch (command) {
                case "undo":
                    event.preventDefault();
                    steps.undo();
                    return;
                case "redo":
                    event.preventDefault();
                    steps.redo();
                    return;
                case "save":
                    event.preventDefault();
                    void store.flush();
                    return;
                case "help":
                    event.preventDefault();
                    chrome.setShortcutsOpen(true);
                    return;
                case "escape":
                    if (chrome.gallery.isOpen) {
                        chrome.closeGallery();
                        restoreFocusTo(selection);
                    } else if (chrome.settings) chrome.closeSettings();
                    else if (selection) store.select(null, { scroll: false });
                    return;
                case "move-up":
                case "move-down":
                    if (!selection) return;
                    event.preventDefault();
                    run.move(selection, command === "move-up" ? -1 : 1);
                    return;
                case "move-left":
                case "move-right": {
                    if (!selection) return;
                    const delta = sidewaysStep(store, selection, command === "move-left" ? "left" : "right");
                    if (delta === null) return;
                    event.preventDefault();
                    run.move(selection, delta);
                    return;
                }
                case "remove":
                    if (!selection) return;
                    event.preventDefault();
                    chrome.confirmRemove.open({
                        id: selection,
                        opener: document.activeElement instanceof HTMLElement ? document.activeElement : null,
                    });
                    return;
                case "duplicate":
                    if (!selection) return;
                    event.preventDefault();
                    run.duplicate(selection);
                    return;
                case "settings":
                    if (!selection) return;
                    event.preventDefault();
                    chrome.openSettings({ kind: "section", id: selection });
                    return;
            }
        },
        [store],
    );

    useEffect(() => {
        window.addEventListener("keydown", handle);
        return () => window.removeEventListener("keydown", handle);
    }, [handle]);

    return handle;
}

const ROWS = [
    ["undo", ["Ctrl/⌘", "Z"]],
    ["redo", ["Ctrl/⌘", "⇧", "Z"]],
    ["save", ["Ctrl/⌘", "S"]],
    ["moveSection", ["Alt", "↑ / ↓ / ← / →"]],
    ["pickUp", ["Space"]],
    ["settings", ["S"]],
    ["hide", ["H"]],
    ["duplicate", ["Ctrl/⌘", "D"]],
    ["remove", ["Delete"]],
    ["deselect", ["Esc"]],
    ["help", ["?"]],
] as const;

export function ShortcutsDialog() {
    const t = useTranslations("composer.editor.shortcuts");
    const ui = useEditorUi();
    return (
        <Dialog open={ui.shortcutsOpen} onOpenChange={ui.setShortcutsOpen} title={t("title")} size="sm">
            <dl className="flex flex-col divide-y divide-divider px-4 py-2" data-testid="composer-shortcuts">
                {ROWS.map(([key, keys]) => (
                    <div key={key} className="flex items-center justify-between gap-3 py-2 text-body-sm">
                        <dt>{t(key)}</dt>
                        <dd className="flex shrink-0 gap-1" dir="ltr">
                            {keys.map((part) => (
                                <kbd
                                    key={part}
                                    className="rounded-[0.3rem] border border-border bg-muted px-1.5 py-0.5 font-sans text-caption font-bold"
                                >
                                    {part}
                                </kbd>
                            ))}
                        </dd>
                    </div>
                ))}
            </dl>
        </Dialog>
    );
}

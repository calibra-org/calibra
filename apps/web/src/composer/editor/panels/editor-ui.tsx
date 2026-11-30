"use client";

import { createContext, type ReactNode, useContext, useMemo, useState } from "react";

import { type OverlayController, useOverlay } from "../ui";

/**
 * The editor chrome's own state (which panel or dialog is open), separate from the document store:
 * none of it is undoable or saved. The settings panel is a docked side sheet (a plain region, not a
 * modal: the canvas stays live next to it); the gallery is an overlay carrying the insertion point
 * it was opened for.
 */
export type SettingsTarget = { kind: "section"; id: string; focusField?: string } | { kind: "page" };

export interface InsertionPoint {
    zone: string;
    index: number;
}

export interface EditorUi {
    settings: SettingsTarget | null;
    openSettings(target: SettingsTarget): void;
    closeSettings(): void;
    /** The open top-bar panel (`registerPanel` key); it and the settings sheet share the inline-end dock. */
    panel: string | null;
    togglePanel(key: string): void;
    closePanel(): void;
    gallery: OverlayController<InsertionPoint>;
    publishOpen: boolean;
    setPublishOpen(open: boolean): void;
    versionsOpen: boolean;
    setVersionsOpen(open: boolean): void;
    shortcutsOpen: boolean;
    setShortcutsOpen(open: boolean): void;
    outlineOpen: boolean;
    setOutlineOpen(open: boolean): void;
    tourOpen: boolean;
    setTourOpen(open: boolean): void;
    /** The section the canvas is dragging (its chrome hides meanwhile). */
    dragging: string | null;
    setDragging(id: string | null): void;
    /** A drag in the outline: the canvas dims the section and draws where it would land. */
    outlineDrop: OutlineDrop | null;
    setOutlineDrop(drop: OutlineDrop | null): void;
    /** A published version shown read-only in place of the canvas. */
    previewVersion: { id: number; number: number; current: boolean } | null;
    setPreviewVersion(version: { id: number; number: number; current: boolean } | null): void;
}

/** The outline's drag in progress: `index` is in the zone's order without the dragged section. */
export interface OutlineDrop {
    id: string;
    zone: string;
    index: number;
}

const UiContext = createContext<EditorUi | null>(null);

export function EditorUiProvider({ children }: { children: ReactNode }) {
    const [settings, setSettings] = useState<SettingsTarget | null>(null);
    const [panel, setPanel] = useState<string | null>(null);
    const gallery = useOverlay<InsertionPoint>();
    const [publishOpen, setPublishOpen] = useState(false);
    const [versionsOpen, setVersionsOpen] = useState(false);
    const [shortcutsOpen, setShortcutsOpen] = useState(false);
    const [outlineOpen, setOutlineOpen] = useState(false);
    const [tourOpen, setTourOpen] = useState(false);
    const [dragging, setDragging] = useState<string | null>(null);
    const [outlineDrop, setOutlineDrop] = useState<OutlineDrop | null>(null);
    const [previewVersion, setPreviewVersion] = useState<EditorUi["previewVersion"]>(null);
    const value = useMemo<EditorUi>(
        () => ({
            settings,
            openSettings: (target) => {
                setSettings(target);
                setPanel(null);
            },
            closeSettings: () => setSettings(null),
            panel,
            togglePanel: (key) => {
                setPanel((open) => (open === key ? null : key));
                setSettings(null);
            },
            closePanel: () => setPanel(null),
            gallery,
            publishOpen,
            setPublishOpen,
            versionsOpen,
            setVersionsOpen,
            shortcutsOpen,
            setShortcutsOpen,
            outlineOpen,
            setOutlineOpen,
            tourOpen,
            setTourOpen,
            dragging,
            setDragging,
            outlineDrop,
            setOutlineDrop,
            previewVersion,
            setPreviewVersion,
        }),
        [
            settings,
            panel,
            gallery,
            publishOpen,
            versionsOpen,
            shortcutsOpen,
            outlineOpen,
            tourOpen,
            dragging,
            outlineDrop,
            previewVersion,
        ],
    );
    return <UiContext.Provider value={value}>{children}</UiContext.Provider>;
}

export function useEditorUi(): EditorUi {
    const ui = useContext(UiContext);
    if (!ui) throw new Error("useEditorUi() outside <EditorUiProvider>");
    return ui;
}

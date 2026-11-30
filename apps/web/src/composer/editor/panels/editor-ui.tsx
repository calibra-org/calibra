"use client";

import { createContext, type ReactNode, useContext, useMemo, useState } from "react";

import type { RemoveRequest } from "../toolbar/delete-dialog";
import { type OverlayController, useOverlay } from "../ui";

/**
 * The editor chrome's own state (which panel or dialog is open), separate from the document store:
 * none of it is undoable or saved. The settings panel is a docked side sheet (a plain region, not a
 * modal: the canvas stays live next to it); the gallery carries the insertion point it was opened
 * for and, like the settings and the top-bar panels, takes the sidebar on a wide editor (a bottom
 * sheet on a phone-sized one). Opening one of the three closes the others.
 */
export type SettingsTarget =
    | {
          kind: "section";
          id: string;
          focusField?: string;
          /** Bumped by each "go to the field", so asking twice focuses twice. */
          focusSeq?: number;
      }
    | { kind: "page" };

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
    /** "Add a section": `isOpen` + `payload` (the insertion point); open and close it through the two below. */
    gallery: OverlayController<InsertionPoint>;
    openGallery(point: InsertionPoint): void;
    closeGallery(): void;
    /** "Delete «…»?" before a section is removed (`confirmRemove.open({ id, opener })`). */
    confirmRemove: OverlayController<RemoveRequest>;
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
    /** A published version shown read-only in place of the canvas. */
    previewVersion: { id: number; number: number; current: boolean } | null;
    setPreviewVersion(version: { id: number; number: number; current: boolean } | null): void;
}

const UiContext = createContext<EditorUi | null>(null);

export function EditorUiProvider({ children }: { children: ReactNode }) {
    const [settings, setSettings] = useState<SettingsTarget | null>(null);
    const [panel, setPanel] = useState<string | null>(null);
    const gallery = useOverlay<InsertionPoint>();
    const confirmRemove = useOverlay<RemoveRequest>();
    const [publishOpen, setPublishOpen] = useState(false);
    const [versionsOpen, setVersionsOpen] = useState(false);
    const [shortcutsOpen, setShortcutsOpen] = useState(false);
    const [outlineOpen, setOutlineOpen] = useState(false);
    const [tourOpen, setTourOpen] = useState(false);
    const [previewVersion, setPreviewVersion] = useState<EditorUi["previewVersion"]>(null);
    const value = useMemo<EditorUi>(
        () => ({
            settings,
            openSettings: (target) => {
                setSettings(target);
                setPanel(null);
                gallery.close();
            },
            closeSettings: () => setSettings(null),
            panel,
            togglePanel: (key) => {
                setPanel((open) => (open === key ? null : key));
                setSettings(null);
                gallery.close();
            },
            closePanel: () => setPanel(null),
            gallery,
            openGallery: (point) => {
                setSettings(null);
                setPanel(null);
                setOutlineOpen(false);
                gallery.open(point);
            },
            closeGallery: gallery.close,
            confirmRemove,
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
            previewVersion,
            setPreviewVersion,
        }),
        [
            settings,
            panel,
            gallery,
            confirmRemove,
            publishOpen,
            versionsOpen,
            shortcutsOpen,
            outlineOpen,
            tourOpen,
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

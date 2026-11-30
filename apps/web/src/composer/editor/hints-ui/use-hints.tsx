"use client";

import type { Hint } from "@calibra/composer";
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";

import { useEditor } from "../state/context";

import { collectHints, dismissKey, type PageHints } from "./collect";

/**
 * The page's hints for every editor surface (toolbar dot, settings panel, outline badges), with
 * per-browser dismissals ("don't show again" is remembered in `localStorage`, guarded: a private
 * window simply forgets them).
 */
const STORAGE_KEY = "calibra.composer.dismissedHints";

function readDismissed(): Set<string> {
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        const parsed = raw ? (JSON.parse(raw) as unknown) : [];
        return new Set(Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : []);
    } catch {
        return new Set();
    }
}

function writeDismissed(keys: Set<string>) {
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...keys].slice(-500)));
    } catch {
        /** Storage is unavailable (private mode, blocked): dismissals last for this visit only. */
    }
}

interface HintsValue extends PageHints {
    dismiss(sectionId: string | null, hint: Hint): void;
    forSection(id: string): Hint[];
}

const HintsContext = createContext<HintsValue | null>(null);

const NO_HINTS: Hint[] = [];

export function HintsProvider({ children }: { children: ReactNode }) {
    const doc = useEditor((s) => s.doc);
    const manifest = useEditor((s) => s.manifest);
    const page = useEditor((s) => s.page);
    const warnings = useEditor((s) => s.warnings);
    const [dismissed, setDismissed] = useState<Set<string>>(() => (typeof window === "undefined" ? new Set() : readDismissed()));

    const dismiss = useCallback((sectionId: string | null, hint: Hint) => {
        setDismissed((current) => {
            const next = new Set(current);
            next.add(dismissKey(sectionId, hint.id));
            writeDismissed(next);
            return next;
        });
    }, []);

    const value = useMemo<HintsValue>(() => {
        const hints = collectHints(doc, manifest, page, warnings, dismissed);
        return { ...hints, dismiss, forSection: (id) => hints.bySection.get(id) ?? NO_HINTS };
    }, [doc, manifest, page, warnings, dismissed, dismiss]);

    return <HintsContext.Provider value={value}>{children}</HintsContext.Provider>;
}

export function useHints(): HintsValue {
    const value = useContext(HintsContext);
    if (!value) throw new Error("useHints() outside <HintsProvider>");
    return value;
}

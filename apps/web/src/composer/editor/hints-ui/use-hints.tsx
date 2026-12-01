"use client";

import type { Hint } from "@calibra/composer";
import { useLocale } from "next-intl";
import {
    createContext,
    type ReactNode,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
    useSyncExternalStore,
} from "react";

import { contentPageHints, contentPageMeta } from "../pages-ui/page-hints";
import { useEditor } from "../state/context";
import { same } from "../state/delta";

import { collectHints, dismissKey, type PageHints, sectionHintView, type SectionHintView, type ShownHint } from "./collect";

/**
 * The page's hints for every editor surface (toolbar dot, settings panel, outline badges), with
 * per-browser dismissals ("don't show again" is remembered in `localStorage`, guarded: a private
 * window simply forgets them).
 *
 * Hints are advice, never urgent: they are recomputed when the browser is idle after a change (not
 * inside the keystroke or the drag that caused it), and each section's list keeps its identity while
 * its hints stay the same, so a surface showing one section's hints re-renders only when those
 * change (`useSectionHints`).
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

const NO_HINTS: ShownHint[] = [];
const EMPTY: PageHints = { bySection: new Map(), page: NO_HINTS, count: 0 };

/** A tiny external store of the current hints; `set` keeps every list that did not change. */
function createHintsStore() {
    let current = EMPTY;
    const listeners = new Set<() => void>();
    return {
        get: () => current,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        set(next: PageHints) {
            const bySection = new Map<string, ShownHint[]>();
            let changed = next.bySection.size !== current.bySection.size || next.count !== current.count;
            for (const [id, list] of next.bySection) {
                const previous = current.bySection.get(id);
                const kept = previous && same(previous, list) ? previous : list;
                if (kept !== previous) changed = true;
                bySection.set(id, kept);
            }
            const page = same(current.page, next.page) ? current.page : next.page;
            if (page !== current.page) changed = true;
            if (!changed) return;
            current = { bySection, page, count: next.count };
            for (const listener of listeners) listener();
        },
    };
}

type HintsStore = ReturnType<typeof createHintsStore>;

interface HintsValue {
    store: HintsStore;
    dismiss(sectionId: string | null, hint: Hint): void;
}

const HintsContext = createContext<HintsValue | null>(null);

/** Runs `task` when the browser is idle (at most `timeout` ms later); returns a cancel function. */
function whenIdle(task: () => void, timeout: number): () => void {
    if (typeof window.requestIdleCallback === "function") {
        const handle = window.requestIdleCallback(task, { timeout });
        return () => window.cancelIdleCallback(handle);
    }
    const handle = window.setTimeout(task, 80);
    return () => window.clearTimeout(handle);
}

export function HintsProvider({ children }: { children: ReactNode }) {
    const doc = useEditor((s) => s.doc);
    const manifest = useEditor((s) => s.manifest);
    const page = useEditor((s) => s.page);
    const warnings = useEditor((s) => s.warnings);
    const pageTarget = useEditor((s) => s.pageTarget);
    const pages = useEditor((s) => s.pages);
    const locale = useLocale();
    const [store] = useState(createHintsStore);
    const [dismissed, setDismissed] = useState<Set<string>>(() => (typeof window === "undefined" ? new Set() : readDismissed()));

    useEffect(
        () =>
            whenIdle(() => {
                const extra = {
                    contentPage: pageTarget ? contentPageMeta(pageTarget) : undefined,
                    hints: contentPageHints({ doc, manifest, pageTarget, pages, locale }),
                };
                store.set(collectHints(doc, manifest, page, warnings, dismissed, extra));
            }, 400),
        [store, doc, manifest, page, warnings, dismissed, pageTarget, pages, locale],
    );

    const dismiss = useCallback((sectionId: string | null, hint: Hint) => {
        setDismissed((current) => {
            const next = new Set(current);
            next.add(dismissKey(sectionId, hint.id));
            writeDismissed(next);
            return next;
        });
    }, []);

    const value = useMemo<HintsValue>(() => ({ store, dismiss }), [store, dismiss]);
    return <HintsContext.Provider value={value}>{children}</HintsContext.Provider>;
}

function useHintsContext(): HintsValue {
    const value = useContext(HintsContext);
    if (!value) throw new Error("useHints() outside <HintsProvider>");
    return value;
}

/** Every hint of the page (re-renders when any of them changes). */
export function useHints(): PageHints {
    const { store } = useHintsContext();
    return useSyncExternalStore(store.subscribe, store.get, store.get);
}

/** One section's hints (a stable list: re-renders only when that section's hints change). */
export function useSectionHints(id: string): ShownHint[] {
    const { store } = useHintsContext();
    const pick = () => store.get().bySection.get(id) ?? NO_HINTS;
    return useSyncExternalStore(store.subscribe, pick, pick);
}

/** One section's hints laid out for a surface: the summary, the per-field lines, the rest (`sectionHintView`). */
export function useSectionHintView(id: string): SectionHintView {
    const hints = useSectionHints(id);
    return useMemo(() => sectionHintView(hints), [hints]);
}

/** "Don't show again". */
export function useDismissHint(): HintsValue["dismiss"] {
    return useHintsContext().dismiss;
}

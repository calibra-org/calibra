"use client";

import { createContext, type ReactNode, useContext, useRef, useSyncExternalStore } from "react";

import { same } from "./delta";
import type { EditorState, EditorStore } from "./store";

const StoreContext = createContext<EditorStore | null>(null);

export function EditorProvider({ store, children }: { store: EditorStore; children: ReactNode }) {
    return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

/** The editor store (dispatch, undo / redo, publish, lock, the frame bridge). */
export function useEditorStore(): EditorStore {
    const store = useContext(StoreContext);
    if (!store) throw new Error("useEditorStore() outside <EditorProvider>");
    return store;
}

/**
 * Subscribes to a slice of the editor state. Select primitives or stable references (the state is
 * immutable, so `s => s.doc` re-renders only when the document changes).
 */
export function useEditor<T>(selector: (state: EditorState) => T): T {
    const store = useEditorStore();
    return useSyncExternalStore(
        store.subscribe,
        () => selector(store.getState()),
        () => selector(store.getState()),
    );
}

const sameInputs = (a: readonly unknown[], b: readonly unknown[]) =>
    a.length === b.length && a.every((value, i) => value === b[i]);

/**
 * A value derived from the editor state that is expensive to compute or returned as a fresh object
 * (availability, labels): `compute` runs only when one of `inputs` (state slices, compared by
 * reference) or `deps` changed, and a result equal to the previous one keeps the previous object,
 * so consumers re-render only when the derived value really changes.
 */
export function useEditorDerived<T>(
    inputs: (state: EditorState) => readonly unknown[],
    compute: () => T,
    deps: readonly unknown[],
): T {
    const store = useEditorStore();
    const cache = useRef<{ inputs: readonly unknown[]; deps: readonly unknown[]; value: T } | null>(null);
    const read = () => {
        const current = inputs(store.getState());
        const cached = cache.current;
        if (cached && sameInputs(cached.inputs, current) && sameInputs(cached.deps, deps)) return cached.value;
        const value = compute();
        const kept = cached && same(cached.value, value) ? cached.value : value;
        cache.current = { inputs: current, deps, value: kept };
        return kept;
    };
    return useSyncExternalStore(store.subscribe, read, read);
}

/**
 * Like {@link useEditor}, for a slice the store may rebuild without changing it (a command that
 * normalizes the theme hands back an equal `identity`): an equal result keeps the previous object.
 */
export function useEditorEqual<T>(selector: (state: EditorState) => T): T {
    const store = useEditorStore();
    return useEditorDerived(
        (s) => [selector(s)],
        () => selector(store.getState()),
        [selector],
    );
}

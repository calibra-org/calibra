"use client";

import { createContext, type ReactNode, useContext, useSyncExternalStore } from "react";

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

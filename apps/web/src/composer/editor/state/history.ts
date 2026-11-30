import type { DesignDocument } from "@calibra/composer";

/**
 * Undo / redo as snapshots: documents are tiny and immutable (structural sharing), so a snapshot per
 * step is simpler and safer than inverse patches. 100 steps; consecutive edits of the same setting
 * within a second merge into one step (typing is one undo step). Pure.
 */
export interface HistoryEntry {
    doc: DesignDocument;
    /** A human label for the step ("Move «Best sellers»"), shown by the history UI. */
    label: string;
    selection: string | null;
}

export interface History {
    past: HistoryEntry[];
    future: HistoryEntry[];
    /** The key + time of the last step, for coalescing. */
    last: { key: string; at: number } | null;
}

export const HISTORY_LIMIT = 100;
export const COALESCE_MS = 1000;

export function emptyHistory(): History {
    return { past: [], future: [], last: null };
}

/**
 * Records `before` as an undo step. With a `coalesceKey` equal to the previous step's (within
 * {@link COALESCE_MS}), the earlier snapshot is kept and nothing new is pushed.
 */
export function record(history: History, before: HistoryEntry, now: number, coalesceKey?: string): History {
    const merge = coalesceKey !== undefined && history.last?.key === coalesceKey && now - history.last.at < COALESCE_MS;
    const last = coalesceKey !== undefined ? { key: coalesceKey, at: now } : null;
    if (merge) return { ...history, future: [], last };
    return { past: [...history.past, before].slice(-HISTORY_LIMIT), future: [], last };
}

/**
 * Steps back: returns the entry to restore and the new history (with `current` pushed to the
 * future). A step's label travels with it: the undone step becomes the redo step under the same
 * label ("Redo: Move «Best sellers»"), whatever label `current` came with.
 */
export function undo(history: History, current: HistoryEntry): { entry: HistoryEntry; history: History } | null {
    const entry = history.past.at(-1);
    if (!entry) return null;
    const redoable = { ...current, label: entry.label };
    return { entry, history: { past: history.past.slice(0, -1), future: [redoable, ...history.future], last: null } };
}

/** Steps forward; the redone step goes back on the undo stack under its own label. */
export function redo(history: History, current: HistoryEntry): { entry: HistoryEntry; history: History } | null {
    const entry = history.future[0];
    if (!entry) return null;
    const undoable = { ...current, label: entry.label };
    return {
        entry,
        history: { past: [...history.past, undoable].slice(-HISTORY_LIMIT), future: history.future.slice(1), last: null },
    };
}

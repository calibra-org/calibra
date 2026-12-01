import type { RichRule, ShellMessage } from "../../protocol";

/**
 * The frame agent ↔ in-place writer hand-off (a tiny store, no tiptap here). The agent imports it
 * statically and pushes what the shell says (rules, patched values, link answers, "start writing");
 * the writer host (`host.tsx`, loaded lazily with tiptap) reads it through `useSyncExternalStore`.
 */
export type LinkAnswer = Extract<ShellMessage, { kind: "rich-link-set" }> & { seq: number };

export interface RichBusState {
    /** The texts the merchant may write in place, with their caps. */
    rules: ReadonlyMap<string, RichRule>;
    /** The shell's optimistic value of each text it patched (absent: the page's own render is current). */
    values: ReadonlyMap<string, Record<string, unknown> | null>;
    /** The text being written, where the click landed (to put the caret there), and a counter per start. */
    editing: { key: string; point: { x: number; y: number } | null; seq: number } | null;
    linkAnswer: LinkAnswer | null;
    /** Bumped when the page's DOM changed (a render landed): the host re-finds its mount points. */
    dom: number;
}

let state: RichBusState = { rules: new Map(), values: new Map(), editing: null, linkAnswer: null, dom: 0 };
const listeners = new Set<() => void>();
let seq = 0;

function set(patch: Partial<RichBusState>): void {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
}

export const richBus = {
    get: (): RichBusState => state,
    subscribe(listener: () => void): () => void {
        listeners.add(listener);
        return () => listeners.delete(listener);
    },
    setRules(rules: readonly RichRule[]): void {
        const next = new Map(rules.map((rule) => [rule.key, rule]));
        set({ rules: next, editing: state.editing && next.has(state.editing.key) ? state.editing : null });
    },
    setValue(key: string, value: Record<string, unknown> | null): void {
        const values = new Map(state.values);
        values.set(key, value);
        set({ values });
    },
    /** Starts writing `key` (no-op without a rule: a read-only editor never writes). */
    start(key: string, point: { x: number; y: number } | null): boolean {
        if (!state.rules.has(key)) return false;
        seq += 1;
        set({ editing: { key, point, seq } });
        return true;
    },
    stop(key?: string): void {
        if (!state.editing || (key !== undefined && state.editing.key !== key)) return;
        set({ editing: null });
    },
    answerLink(answer: Omit<LinkAnswer, "seq">): void {
        seq += 1;
        set({ linkAnswer: { ...answer, seq } });
    },
    touchDom(): void {
        set({ dom: state.dom + 1 });
    },
    reset(): void {
        state = { rules: new Map(), values: new Map(), editing: null, linkAnswer: null, dom: 0 };
    },
};

/** The rich-text root a DOM node sits in (the page's rendering or the writer's slot), and its key. */
export function richKeyAt(target: EventTarget | null): string | null {
    if (!(target instanceof Element)) return null;
    const root = target.closest("[data-cmp-rich], [data-cmp-rich-slot]");
    return root?.getAttribute("data-cmp-rich") ?? root?.getAttribute("data-cmp-rich-slot") ?? null;
}

/** Whether a DOM node is inside an in-place writer (or its floating chrome). */
export function inWriter(target: EventTarget | null): boolean {
    return target instanceof Element && target.closest("[data-cmp-rich-slot], [data-cmp-rich-chrome]") !== null;
}

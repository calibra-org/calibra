"use client";

import type { RichDoc } from "@calibra/composer";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";

import { richDocFor } from "#/lib/content/rich-model";
import type { RichTextClasses } from "#/lib/content/rich-text";

import type { FrameMessage } from "../../protocol";

import { richBus, type RichBusState } from "./bus";
import { ownDoc, sameJson } from "./model";
import { hiddenRootsCss, WRITER_CSS } from "./styles";
import { Writer, type WriterMount } from "./writer";

/**
 * The in-place writers of a canvas frame (lazy: this module and tiptap load only in the editor's
 * frame, the first time the page holds a formatted text). For every text the page renders
 * (`data-cmp-rich` + its empty `data-cmp-rich-slot`), a writer is mounted in the slot when the
 * merchant writes it, or when the shell's draft is ahead of what the page rendered (an undo, an
 * unsaved change after a reload); the page's own rendering is hidden meanwhile. When the page's
 * rendering matches again (a server render caught up), the writer leaves and React's markup shows.
 */

interface Rendered {
    root: HTMLElement;
    slot: HTMLElement;
    doc: RichDoc | null;
    /** `""` when the page rendered the empty placeholder. */
    locale: string;
    classes: RichTextClasses;
}

/** Parsed attribute values by their text: the same rendering always yields the same object (stable props). */
const parsed = new Map<string, unknown>();

function parse<T>(raw: string | null, fallback: T): T {
    if (!raw) return fallback;
    if (parsed.has(raw)) return parsed.get(raw) as T;
    let value: unknown = fallback;
    try {
        value = JSON.parse(raw);
    } catch {
        value = fallback;
    }
    if (parsed.size > 200) parsed.clear();
    parsed.set(raw, value);
    return value as T;
}

function rendered(key: string): Rendered | null {
    const root = document.querySelector<HTMLElement>(`[data-cmp-rich="${CSS.escape(key)}"]`);
    const slot = document.querySelector<HTMLElement>(`[data-cmp-rich-slot="${CSS.escape(key)}"]`);
    if (!root || !slot) return null;
    const doc = parse<RichDoc | null>(root.getAttribute("data-cmp-rich-doc"), null);
    return {
        root,
        slot,
        doc: doc && Array.isArray(doc.blocks) && doc.blocks.length > 0 ? doc : null,
        locale: root.getAttribute("data-cmp-rich-locale") ?? "",
        classes: parse<RichTextClasses>(root.getAttribute("data-cmp-rich-classes"), {}),
    };
}

/** Which writers the page needs now, and which texts only a server render can show. */
function plan(state: RichBusState, locale: "fa" | "en"): { mounts: WriterMount[]; stale: string[] } {
    const keys = new Set(state.values.keys());
    if (state.editing) keys.add(state.editing.key);
    const mounts: WriterMount[] = [];
    const stale: string[] = [];
    for (const key of keys) {
        const page = rendered(key);
        if (!page) {
            if (state.values.has(key)) stale.push(key);
            continue;
        }
        const value = state.values.get(key);
        const rule = state.rules.get(key) ?? null;
        const base = { key, slot: page.slot, classes: page.classes, rule, value };
        if (state.editing?.key === key && rule) {
            const doc = state.values.has(key) ? ownDoc(value, locale) : page.locale === locale ? page.doc : null;
            mounts.push({ ...base, doc, docLocale: locale, editing: state.editing });
            continue;
        }
        if (!state.values.has(key)) continue;
        const shown = richDocFor(value, locale);
        if (!shown) {
            /** Emptied: the page shows its placeholder after a server render. */
            if (page.doc) stale.push(key);
            continue;
        }
        if (page.locale === shown.locale && sameJson(page.doc, shown.doc)) continue;
        mounts.push({ ...base, doc: shown.doc, docLocale: shown.locale, editing: null });
    }
    return { mounts, stale };
}

export default function RichHost({ locale, post }: { locale: string; post: (message: FrameMessage) => void }) {
    const state = useSyncExternalStore(richBus.subscribe, richBus.get, richBus.get);
    const lang = locale === "en" ? "en" : "fa";
    const { mounts, stale } = useMemo(() => plan(state, lang), [state, lang]);

    /** Ask the shell for one server render per value the page cannot show. */
    const reported = useRef(new Map<string, unknown>());
    useEffect(() => {
        let ask = false;
        for (const key of stale) {
            const value = state.values.get(key);
            if (reported.current.get(key) !== value) {
                reported.current.set(key, value);
                ask = true;
            }
        }
        if (ask) post({ kind: "stale" });
    }, [stale, state.values, post]);

    const editingKey = state.editing?.key ?? null;
    useEffect(() => {
        post({ kind: "rich-editing", key: editingKey });
    }, [editingKey, post]);

    const hidden = hiddenRootsCss(mounts.map((mount) => mount.key));
    return (
        <>
            <style data-cmp-rich-style="">{WRITER_CSS + hidden}</style>
            {mounts.map((mount) => (
                <Writer key={mount.key} mount={mount} locale={lang} linkAnswer={state.linkAnswer} post={post} />
            ))}
        </>
    );
}

"use client";

import { formatNumber } from "@raayti/shared/format";
import type { Locale } from "@raayti/shared/i18n";
import { type Attention, createAttention, createTabController, type TabController, type TabJob } from "@raayti/shared/tab";
import { useLocale } from "next-intl";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

/**
 * What a panel's browser tab says (`packages/shared/src/tab`): the page's record in its title, and
 * the live state as a word, a count and one mark on the icon. The server's metadata names the page;
 * these hooks only add what the browser learns later. There is one tab, so there is one controller.
 */
let controller: TabController | null = null;
let attention: Attention | null = null;

function tab(): TabController {
    controller ??= createTabController();
    return controller;
}

function watch(): Attention {
    attention ??= createAttention();
    return attention;
}

/** How long the unsaved dot outlives the last change, so it does not blink while a form saves. */
const UNSAVED_LINGER_MS = 400;
/** How long someone has to be back before what they came for counts as seen. */
const SEEN_AFTER_MS = 1_000;
/** The most a tab counts to. */
const MAX_COUNT = 9;

function useSource(): symbol {
    const [source] = useState(() => Symbol("tab"));
    return source;
}

/** Name the open record in the title, in place of the server's general word. Null until it is known. */
export function useTabTitle(page: string | null | undefined): void {
    const source = useSource();
    const title = page === undefined || page === "" ? null : page;
    useEffect(() => {
        tab().setPage(source, title);
    }, [source, title]);
    useEffect(() => () => tab().setPage(source, null), [source]);
}

/**
 * Make the title exactly `name`, with nothing around it. For a page that is printed: the browser
 * offers the title as the PDF's file name, where «·» and direction marks do not belong.
 */
export function useTabFileName(name: string | null): void {
    const source = useSource();
    useLayoutEffect(() => {
        tab().setFileName(source, name);
    }, [source, name]);
    useEffect(() => () => tab().setFileName(source, null), [source]);
}

/** Say which view of a list is open. Null for the view it opens on. */
export function useTabView(view: string | null): void {
    const source = useSource();
    useEffect(() => {
        tab().setView(source, view);
    }, [source, view]);
    useEffect(() => () => tab().setView(source, null), [source]);
}

/** Put the unsaved dot before the title while `when`. */
export function useTabUnsaved(when: boolean): void {
    const source = useSource();
    useEffect(() => {
        if (when) {
            tab().setUnsaved(source, true);
            return;
        }
        const timer = window.setTimeout(() => tab().setUnsaved(source, false), UNSAVED_LINGER_MS);
        return () => window.clearTimeout(timer);
    }, [source, when]);
    useEffect(() => () => tab().setUnsaved(source, false), [source]);
}

/**
 * Say that work is at risk («ذخیره نشد»), until it no longer is. `afterMs` lets a state that mostly
 * mends itself (a dropped connection) pass without a word.
 */
export function useTabProblem(problem: string | null, afterMs = 0): void {
    const source = useSource();
    useEffect(() => {
        if (problem === null || afterMs === 0) {
            tab().setProblem(source, problem);
            return;
        }
        const timer = window.setTimeout(() => tab().setProblem(source, problem), afterMs);
        return () => window.clearTimeout(timer);
    }, [source, problem, afterMs]);
    useEffect(() => () => tab().setProblem(source, null), [source]);
}

/** Whether someone is looking at this tab now: visible, focused, and touched in the last minute. */
export function useTabAttention(): boolean {
    return useSyncExternalStore(
        (listener) => watch().subscribe(listener),
        () => watch().get(),
        () => false,
    );
}

/** True once someone has been looking for a second: long enough to have seen what changed. */
export function useTabSeen(): boolean {
    const here = useTabAttention();
    const [seen, setSeen] = useState(false);
    useEffect(() => {
        const timer = window.setTimeout(() => setSeen(here), here ? SEEN_AFTER_MS : 0);
        return () => window.clearTimeout(timer);
    }, [here]);
    return here && seen;
}

/**
 * Follow a job this page runs. The end is told only to someone who was away for it, and only if the
 * page saw it running: opening an old, finished job is not news.
 */
export function useTabJob(job: TabJob | null): void {
    const source = useSource();
    const seen = useTabSeen();
    const state = job?.state ?? null;
    const label = job?.label ?? "";
    const running = useRef(false);
    useEffect(() => {
        if (state === "running") {
            running.current = true;
            tab().setJob(source, { state, label });
            return;
        }
        if (state === null || seen) running.current = false;
        tab().setJob(source, state !== null && running.current ? { state, label } : null);
    }, [source, state, label, seen]);
    useEffect(() => () => tab().setJob(source, null), [source]);
}

/** Show how many things arrived since the person last looked. */
export function useTabNews(count: number): void {
    const locale = useLocale() as Locale;
    useEffect(() => {
        tab().setNews(count, (value) =>
            value > MAX_COUNT ? `${formatNumber(MAX_COUNT, locale)}+` : formatNumber(value, locale),
        );
    }, [count, locale]);
    useEffect(() => () => tab().setNews(0, String), []);
}

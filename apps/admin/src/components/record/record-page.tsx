"use client";

import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";

import { cn } from "#/lib/utils";

import { LeaveGuardBoundary } from "./leave-guard";
import { type RecordFormController, RecordFormScope } from "./record-form";
import { RecordHeader, type RecordHeaderProps, scrollParent } from "./record-header";
import {
    RECORD_ACTIVITY,
    RECORD_ASIDE,
    RECORD_EDITOR_ASIDE,
    RECORD_EDITOR_BAR,
    RECORD_EDITOR_BODY,
    RECORD_EDITOR_FRAME,
    RECORD_EDITOR_MAIN,
    RECORD_GRID,
    RECORD_LEAD,
    RECORD_MAIN,
    RECORD_SINGLE,
    RECORD_STACK,
    RECORD_WIDTH,
    type RecordArchetype,
} from "./record-layout";

export interface RecordPageProps {
    /**
     * `split` (A: main + 20rem aside), `single` (B: one 48rem column) or `editor` (a full-pane document
     * pane + inspector pane, for a writing surface). See §1.2 for choosing.
     */
    archetype: RecordArchetype;
    header: RecordHeaderProps;
    /** One-line `RecordBanner` under the header (trashed, locked, risk). */
    banner?: ReactNode;
    /** The lead card (status / summary / customer): first in the aside, first after the banner on phones. */
    lead?: ReactNode;
    /** The main column's cards, in order of use. */
    main: ReactNode;
    /** The remaining aside cards (relations, organisation, read-mostly facts). */
    aside?: ReactNode;
    /** The activity card: the last main card on desktop, the last thing on a phone. */
    activity?: ReactNode;
    /**
     * The page's form (`useRecordForm`). Gives the header its unsaved-changes note, Discard and ⌘S,
     * and arms the leave guard while dirty. The page itself becomes the `<form>`, so fields can live
     * in any column; Enter in a field saves only when there is something to save.
     */
    form?: RecordFormController;
    /** Overlays (dialogs, sheets) that belong to the page. */
    children?: ReactNode;
    className?: string;
}

/** `<main>`'s top padding plus the sticky aside's offset (`top-12`) plus a breathing gap under it. */
const ASIDE_RESERVED_PX = 20 + 48 + 24;

/** Whether the aside fits the viewport under the sticky header; a taller one scrolls with the page. */
function useAsideFits(): [React.RefObject<HTMLDivElement | null>, boolean] {
    const ref = useRef<HTMLDivElement>(null);
    const [fits, setFits] = useState(true);
    useEffect(() => {
        const node = ref.current;
        if (node === null || typeof ResizeObserver === "undefined") return;
        const measure = () => setFits(node.getBoundingClientRect().height <= window.innerHeight - ASIDE_RESERVED_PX);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(node);
        window.addEventListener("resize", measure);
        return () => {
            observer.disconnect();
            window.removeEventListener("resize", measure);
        };
    }, []);
    return [ref, fits];
}

/** Where the editor frame's panes sit side by side (`xl`, as in `RECORD_EDITOR_BODY`). */
const EDITOR_SPLIT_QUERY = "(min-width: 80rem)";

/**
 * The editor frame's bar: publishes its height as `--record-header-height` on the frame (so the
 * document's sticky toolbar sits flush under it while `<main>` scrolls, below `xl`), and reports
 * whether the document has scrolled under it (`data-stuck`, so the header can swap its label for the
 * record's name). The document scrolls in its own pane from `xl` and in `<main>` below it.
 */
function useEditorBar(bar: RefObject<HTMLDivElement | null>, pane: RefObject<HTMLDivElement | null>): boolean {
    const [stuck, setStuck] = useState(false);
    useLayoutEffect(() => {
        const node = bar.current;
        const host = node?.closest<HTMLElement>("[data-slot=record-page]") ?? null;
        if (node === null || host === null || typeof ResizeObserver === "undefined") return;
        const publish = () => host.style.setProperty("--record-header-height", `${node.getBoundingClientRect().height}px`);
        publish();
        const observer = new ResizeObserver(publish);
        observer.observe(node);
        return () => {
            observer.disconnect();
            host.style.removeProperty("--record-header-height");
        };
    }, [bar]);
    useEffect(() => {
        const node = pane.current;
        if (node === null) return;
        let scroller: HTMLElement | null = null;
        const onScroll = () => setStuck((scroller?.scrollTop ?? 0) > 0);
        const attach = () => {
            scroller?.removeEventListener("scroll", onScroll);
            const { overflowY } = getComputedStyle(node);
            scroller = overflowY === "auto" || overflowY === "scroll" ? node : scrollParent(node);
            scroller?.addEventListener("scroll", onScroll, { passive: true });
            onScroll();
        };
        attach();
        const split = typeof window.matchMedia === "function" ? window.matchMedia(EDITOR_SPLIT_QUERY) : null;
        split?.addEventListener("change", attach);
        return () => {
            split?.removeEventListener("change", attach);
            scroller?.removeEventListener("scroll", onScroll);
        };
    }, [pane]);
    return stuck;
}

/**
 * The editor frame (archetype `editor`): the bar (header + banner) across the pane, then the
 * document pane (`main`, then `activity`) and the inspector pane (`lead`, then `aside`). The header
 * is not sticky itself: the bar is the frame's fixed top edge.
 */
function EditorFrameBody({
    header,
    banner,
    lead,
    main,
    aside,
    activity,
}: Pick<RecordPageProps, "header" | "banner" | "lead" | "main" | "aside" | "activity">) {
    const bar = useRef<HTMLDivElement>(null);
    const pane = useRef<HTMLDivElement>(null);
    const stuck = useEditorBar(bar, pane);
    return (
        <>
            <div ref={bar} data-slot="record-bar" data-stuck={stuck || undefined} className={RECORD_EDITOR_BAR}>
                <RecordHeader {...header} sticky={false} className={cn("border-b-0", header.className)} />
                {banner}
            </div>
            <div className={RECORD_EDITOR_BODY}>
                <div ref={pane} data-slot="record-main" className={RECORD_EDITOR_MAIN}>
                    {main}
                    {activity}
                </div>
                <div data-slot="record-aside" className={RECORD_EDITOR_ASIDE}>
                    {lead}
                    {aside}
                </div>
            </div>
        </>
    );
}

/**
 * Every single-record page (`docs/detail-pages.md` §1): the sticky `RecordHeader`, an optional banner,
 * then one of the two archetypes, centred.
 *
 * - **Split (A)** `max-w-[80rem]`: main `minmax(0,1fr)` + a 20rem aside from `xl`, the aside sticky
 *   under the header while it fits. Below `xl` both columns are `display: contents`, so the phone
 *   order is header, banner, **lead**, main cards, the remaining aside cards, activity last.
 * - **Single (B)** `max-w-[48rem]`: lead, main, aside and activity stacked.
 *
 * - **Editor** full pane: see {@link EditorFrameBody}.
 *
 * The aside never holds the form's main fields: status and visibility controls, the summary,
 * relations, organisation pickers and read-mostly facts only.
 */
export function RecordPage({
    archetype,
    header,
    banner,
    lead,
    main,
    aside,
    activity,
    form,
    children,
    className,
}: RecordPageProps) {
    const [asideRef, fits] = useAsideFits();
    const editor = archetype === "editor";
    const body =
        archetype === "split" ? (
            <div className={RECORD_GRID}>
                <div data-slot="record-main" className={RECORD_MAIN}>
                    {main}
                    {activity !== undefined && <div className={cn(RECORD_ACTIVITY, "min-w-0")}>{activity}</div>}
                </div>
                <div ref={asideRef} data-slot="record-aside" data-fits={fits} className={RECORD_ASIDE}>
                    {lead !== undefined && <div className={cn(RECORD_LEAD, "min-w-0")}>{lead}</div>}
                    {aside}
                </div>
            </div>
        ) : (
            <div className={RECORD_SINGLE}>
                {lead}
                {main}
                {aside}
                {activity}
            </div>
        );

    const content = editor ? (
        <>
            <EditorFrameBody header={header} banner={banner} lead={lead} main={main} aside={aside} activity={activity} />
            {children}
        </>
    ) : (
        <>
            <RecordHeader {...header} />
            {banner}
            {body}
            {children}
        </>
    );
    const frame = cn(RECORD_WIDTH[archetype], editor ? RECORD_EDITOR_FRAME : RECORD_STACK, className);

    if (form === undefined) {
        return (
            <section data-slot="record-page" data-archetype={archetype} className={frame}>
                {content}
            </section>
        );
    }
    return (
        <RecordFormScope value={form}>
            <LeaveGuardBoundary guard={form.guard}>
                <form {...form.formProps} data-slot="record-page" data-archetype={archetype} className={frame}>
                    {content}
                </form>
            </LeaveGuardBoundary>
        </RecordFormScope>
    );
}

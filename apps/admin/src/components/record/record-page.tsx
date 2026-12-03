"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

import { cn } from "#/lib/utils";

import { LeaveGuardBoundary } from "./leave-guard";
import { type RecordFormController, RecordFormScope } from "./record-form";
import { RecordHeader, type RecordHeaderProps } from "./record-header";
import {
    RECORD_ACTIVITY,
    RECORD_ASIDE,
    RECORD_GRID,
    RECORD_LEAD,
    RECORD_MAIN,
    RECORD_SINGLE,
    RECORD_STACK,
    RECORD_WIDTH,
    type RecordArchetype,
} from "./record-layout";

export interface RecordPageProps {
    /** `split` (A: main + 20rem aside) or `single` (B: one 48rem column). See §1.2 for choosing. */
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

/**
 * Every single-record page (`docs/detail-pages.md` §1): the sticky `RecordHeader`, an optional banner,
 * then one of the two archetypes, centred.
 *
 * - **Split (A)** `max-w-[80rem]`: main `minmax(0,1fr)` + a 20rem aside from `xl`, the aside sticky
 *   under the header while it fits. Below `xl` both columns are `display: contents`, so the phone
 *   order is header, banner, **lead**, main cards, the remaining aside cards, activity last.
 * - **Single (B)** `max-w-[48rem]`: lead, main, aside and activity stacked.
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

    const content = (
        <>
            <RecordHeader {...header} />
            {banner}
            {body}
            {children}
        </>
    );
    const frame = cn(RECORD_WIDTH[archetype], RECORD_STACK, className);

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

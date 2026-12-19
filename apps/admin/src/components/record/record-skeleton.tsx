import { Skeleton } from "#/components/ui/skeleton";
import { cn } from "#/lib/utils";

import {
    RECORD_ASIDE,
    RECORD_EDITOR_ASIDE,
    RECORD_EDITOR_BAR,
    RECORD_EDITOR_BODY,
    RECORD_EDITOR_FRAME,
    RECORD_EDITOR_MAIN,
    RECORD_GRID,
    RECORD_MAIN,
    RECORD_SINGLE,
    RECORD_STACK,
    RECORD_WIDTH,
    type RecordArchetype,
} from "./record-layout";

const MAIN_HEIGHTS = ["h-56", "h-40", "h-48", "h-36", "h-44"];
const ASIDE_HEIGHTS = ["h-44", "h-32", "h-28", "h-36"];

function CardSkeleton({ className }: { className?: string }) {
    return (
        <div className={cn("flex flex-col gap-4 rounded-lg border border-border bg-card px-4 pt-3.5 pb-4", className)}>
            <Skeleton className="h-4 w-32" />
            <Skeleton className="min-h-0 w-full flex-1" />
        </div>
    );
}

/**
 * The editor frame's loading geometry: the bar, a document line or two on the reading column, and
 * the inspector pane's sections parted by hairlines. Carries the frame's own attributes so the
 * shell drops its padding for it exactly as it does for the loaded page.
 */
function EditorFrameSkeleton({ sections }: { sections: number }) {
    return (
        <section
            data-slot="record-page"
            data-archetype="editor"
            className={cn(RECORD_WIDTH.editor, RECORD_EDITOR_FRAME)}
            aria-busy="true"
        >
            <div className={RECORD_EDITOR_BAR}>
                <header className="flex min-h-8 items-center justify-between gap-4">
                    <div className="flex items-center gap-1.5">
                        <Skeleton className="size-7 rounded-md" />
                        <Skeleton className="h-6 w-44" />
                        <Skeleton className="h-5 w-14 rounded-full" />
                    </div>
                    <div className="flex items-center gap-2">
                        <Skeleton className="size-7 rounded-md" />
                        <Skeleton className="h-7 w-20" />
                    </div>
                </header>
            </div>
            <div className={RECORD_EDITOR_BODY}>
                <div className={RECORD_EDITOR_MAIN}>
                    <div className="min-h-11 border-sidebar-border border-b" />
                    <div className="mx-auto flex w-full max-w-[44rem] flex-col gap-4 px-4 pt-14 md:px-0">
                        <Skeleton className="h-9 w-2/3" />
                        <Skeleton className="h-4 w-full" />
                        <Skeleton className="h-4 w-5/6" />
                    </div>
                </div>
                <div className={RECORD_EDITOR_ASIDE}>
                    {ASIDE_HEIGHTS.slice(0, sections).map((height) => (
                        <div key={height} className="flex flex-col gap-3 border-sidebar-border border-b p-5 last:border-b-0">
                            <Skeleton className="h-4 w-24" />
                            <Skeleton className={cn("w-full", height === "h-44" ? "h-24" : "h-9")} />
                        </div>
                    ))}
                </div>
            </div>
        </section>
    );
}

export interface RecordPageSkeletonProps {
    archetype?: RecordArchetype;
    mainCards?: number;
    asideCards?: number;
    /** Reserve the stats strip at the top of the main column. */
    stats?: boolean;
}

/**
 * The record page's loading geometry (`docs/detail-pages.md` §1.8), drawn from the same layout
 * constants as `RecordPage`: header with its back arrow, then the split grid (main + aside) or the
 * single column. Each route's `loading.tsx` renders it, and the view shows it while its query is
 * pending, so there is one skeleton and nothing jumps. A server component: no client JavaScript.
 */
export function RecordPageSkeleton({
    archetype = "split",
    mainCards = 3,
    asideCards = 2,
    stats = false,
}: RecordPageSkeletonProps) {
    if (archetype === "editor") return <EditorFrameSkeleton sections={asideCards} />;
    const main = (
        <>
            {stats && <Skeleton className="h-[4.5rem] w-full rounded-lg" />}
            {MAIN_HEIGHTS.slice(0, mainCards).map((height) => (
                <CardSkeleton key={height} className={height} />
            ))}
        </>
    );
    return (
        <section className={cn(RECORD_WIDTH[archetype], RECORD_STACK)} aria-busy="true">
            <header className="flex min-h-8 items-center justify-between gap-4">
                <div className="flex items-center gap-1.5">
                    <Skeleton className="size-7 rounded-md" />
                    <Skeleton className="h-6 w-44" />
                    <Skeleton className="h-5 w-14 rounded-full" />
                </div>
                <div className="flex items-center gap-2">
                    <Skeleton className="size-7 rounded-md" />
                    <Skeleton className="h-7 w-20" />
                </div>
            </header>
            {archetype === "split" ? (
                <div className={RECORD_GRID}>
                    <div className={RECORD_MAIN}>{main}</div>
                    <div className={RECORD_ASIDE}>
                        {ASIDE_HEIGHTS.slice(0, asideCards).map((height) => (
                            <CardSkeleton key={height} className={height} />
                        ))}
                    </div>
                </div>
            ) : (
                <div className={RECORD_SINGLE}>{main}</div>
            )}
        </section>
    );
}

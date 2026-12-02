import { FillPage, fillGrowClass } from "@raayti/panel-kit/fill-page";

import { Skeleton } from "#/components/ui/skeleton";
import { cn } from "#/lib/utils";

/**
 * Route-level loading states (`loading.tsx`) for the authenticated panel. A `loading.tsx` is what
 * lets the router prefetch a dynamic route up to its boundary and swap the page area the moment a
 * sidebar link is clicked, so the shell never sits still waiting for the server. Each skeleton
 * mirrors the geometry of the page that replaces it (title row, tabs and toolbar, the filled table
 * card; or a document's header and cards), so nothing jumps when the real page streams in.
 * Server components: no client JavaScript ships for them.
 */

const ROWS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"];
const COLUMNS = ["a", "b", "c", "d", "e"];

/** The page header's title row: a 28px title (`text-page`) and room for actions at the inline end. */
function HeaderSkeleton({ back = false, actions = true }: { back?: boolean; actions?: boolean }) {
    return (
        <header className="flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="flex items-center gap-1.5">
                {back && <Skeleton className="size-7 rounded-md" />}
                <Skeleton className="h-6 w-40" />
            </div>
            {actions && (
                <div className="flex items-center gap-2">
                    <Skeleton className="h-7 w-24" />
                    <Skeleton className="h-7 w-28" />
                </div>
            )}
        </header>
    );
}

/**
 * A list page (`<FillPage>`): header, the count-tab strip, the toolbar, and the table card that
 * fills the rest of the viewport with its 40px header band and rows.
 */
export function ListPageSkeleton({ tabs = true }: { tabs?: boolean }) {
    return (
        <FillPage className="gap-3" aria-busy="true">
            <HeaderSkeleton />
            {tabs && (
                <div className="flex h-9 items-end gap-4 border-border border-b">
                    {["a", "b", "c", "d"].map((k) => (
                        <Skeleton key={k} className="mb-2 h-4 w-16" />
                    ))}
                </div>
            )}
            <div className="flex h-8 items-center gap-2">
                <Skeleton className="h-8 w-64" />
                <Skeleton className="h-8 w-20" />
                <Skeleton className="h-8 w-20" />
            </div>
            <div className={cn("overflow-hidden rounded-lg border border-border bg-card shadow-xs", fillGrowClass)}>
                <div className="flex h-10 items-center gap-4 border-border-strong border-b bg-inset px-4">
                    {COLUMNS.map((k) => (
                        <Skeleton key={k} className="h-3 flex-1" />
                    ))}
                </div>
                {ROWS.map((r) => (
                    <div key={r} className="flex h-14 items-center gap-4 border-border border-b px-4 last:border-0">
                        <Skeleton className="size-8 shrink-0 rounded-md" />
                        <Skeleton className="h-3.5 flex-[3]" />
                        <Skeleton className="h-3.5 flex-1" />
                        <Skeleton className="h-3.5 flex-1" />
                        <Skeleton className="h-3.5 flex-1" />
                    </div>
                ))}
            </div>
        </FillPage>
    );
}

/** A card of the document skeletons: a heading line over a body of the given height. */
function CardSkeleton({ className }: { className?: string }) {
    return (
        <div className={cn("flex flex-col gap-4 rounded-lg border border-border bg-card p-4 shadow-xs", className)}>
            <Skeleton className="h-4 w-32" />
            <Skeleton className="min-h-0 w-full flex-1" />
        </div>
    );
}

/**
 * A document page (dashboard, analytics, settings, profile): header, a row of four tiles, then two
 * wide cards. Documents keep page scroll, so this is a plain section.
 */
export function DocumentPageSkeleton() {
    return (
        <section className="flex flex-col gap-4" aria-busy="true">
            <HeaderSkeleton />
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {["a", "b", "c", "d"].map((k) => (
                    <CardSkeleton key={k} className="h-24" />
                ))}
            </div>
            <div className="grid gap-3 lg:grid-cols-3">
                <CardSkeleton className="h-72 lg:col-span-2" />
                <CardSkeleton className="h-72" />
            </div>
        </section>
    );
}

/**
 * A record page (a product, an order, a customer, a new record): header with its back arrow, the
 * main column of cards and the side column.
 */
export function DetailPageSkeleton() {
    return (
        <section className="flex flex-col gap-4" aria-busy="true">
            <HeaderSkeleton back />
            <div className="grid gap-4 lg:grid-cols-3">
                <div className="flex flex-col gap-4 lg:col-span-2">
                    <CardSkeleton className="h-56" />
                    <CardSkeleton className="h-40" />
                </div>
                <div className="flex flex-col gap-4">
                    <CardSkeleton className="h-32" />
                    <CardSkeleton className="h-48" />
                </div>
            </div>
        </section>
    );
}

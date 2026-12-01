import { Skeleton } from "#/components/ui/misc";

/**
 * An account page's loading state while its personal content streams in (`ShopperHole`): the
 * page's card with its heading and three order-card rows, the geometry most account pages settle
 * into, inside the account rail that is already on screen.
 */
export function AccountSkeleton() {
    return (
        <section aria-busy="true" className="rounded-xl border border-border bg-surface p-4 sm:p-6">
            <Skeleton className="mb-6 h-7 w-48" />
            <div className="space-y-4">
                {Array.from({ length: 3 }, (_, i) => (
                    <div key={i} className="space-y-3 rounded-xl border border-border p-4">
                        <div className="flex gap-2">
                            <Skeleton className="h-5 w-24" />
                            <Skeleton className="h-5 w-20" />
                        </div>
                        <Skeleton className="h-4 w-2/3" />
                        <div className="flex gap-2">
                            {Array.from({ length: 4 }, (_, j) => (
                                <Skeleton key={j} className="size-16 rounded-lg" />
                            ))}
                        </div>
                    </div>
                ))}
            </div>
        </section>
    );
}

import { Skeleton } from "#/components/ui/misc";

/** Streaming fallback while a shop page's data loads — a grid of card silhouettes. */
export default function Loading() {
    return (
        <div className="space-y-6" aria-busy="true">
            <Skeleton className="h-8 w-56" />
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
                {Array.from({ length: 8 }, (_, i) => (
                    <Skeleton key={i} className="aspect-[3/4]" />
                ))}
            </div>
        </div>
    );
}

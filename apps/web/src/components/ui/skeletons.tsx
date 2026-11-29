import { ProductGridSkeleton } from "#/components/product/product-card";
import { Skeleton } from "#/components/ui/misc";

/** Catalog loading state: same header, toolbar, sidebar, and grid geometry as the loaded page. */
export function CatalogSkeleton() {
    return (
        <div className="space-y-5" aria-busy="true">
            <div className="space-y-2.5">
                <Skeleton className="h-8 w-56" />
                <Skeleton className="h-4 w-24" />
            </div>
            <div className="flex gap-2 lg:hidden">
                <Skeleton className="h-9 flex-1" />
                <Skeleton className="h-9 flex-1" />
            </div>
            <div className="grid gap-6 lg:grid-cols-[16.5rem_minmax(0,1fr)] lg:gap-8">
                <div className="hidden space-y-4 rounded-xl border border-border bg-surface p-5 lg:block">
                    <Skeleton className="h-5 w-24" />
                    {Array.from({ length: 3 }, (_, i) => (
                        <Skeleton key={i} className="h-5 w-40" />
                    ))}
                    <Skeleton className="h-10 w-full" />
                    {Array.from({ length: 5 }, (_, i) => (
                        <Skeleton key={`b-${i}`} className="h-5 w-32" />
                    ))}
                </div>
                <div className="space-y-5">
                    <Skeleton className="hidden h-8 w-[28rem] max-w-full lg:block" />
                    <ProductGridSkeleton count={8} />
                </div>
            </div>
        </div>
    );
}

/** Cart loading state: line rows and the summary panel in their final positions. */
export function CartSkeleton() {
    return (
        <div className="space-y-6" aria-busy="true">
            <Skeleton className="h-8 w-40" />
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_23rem]">
                <div className="divide-y divide-border rounded-xl border border-border bg-surface px-4 sm:px-5">
                    {Array.from({ length: 3 }, (_, i) => (
                        <div key={i} className="flex gap-4 py-5">
                            <Skeleton className="size-24 shrink-0 rounded-lg sm:size-28" />
                            <div className="flex-1 space-y-3">
                                <Skeleton className="h-4 w-3/4" />
                                <Skeleton className="h-4 w-1/3" />
                                <div className="flex justify-between pt-4">
                                    <Skeleton className="h-10 w-32" />
                                    <Skeleton className="h-6 w-24" />
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
                <div className="space-y-4 rounded-xl border border-border bg-surface p-5">
                    <Skeleton className="h-6 w-32" />
                    <Skeleton className="h-11 w-full" />
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-6 w-full" />
                    <Skeleton className="h-12 w-full" />
                </div>
            </div>
        </div>
    );
}

/** Product page loading state: gallery square beside the title, price, and buy box. */
export function ProductSkeleton() {
    return (
        <div className="space-y-6" aria-busy="true">
            <Skeleton className="h-4 w-64" />
            <div className="grid gap-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-12">
                <Skeleton className="aspect-square rounded-2xl" />
                <div className="space-y-4">
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-8 w-full" />
                    <Skeleton className="h-8 w-2/3" />
                    <Skeleton className="h-4 w-40" />
                    <div className="space-y-4 rounded-xl border border-border bg-surface p-5">
                        <Skeleton className="h-9 w-48" />
                        <Skeleton className="h-10 w-full" />
                        <Skeleton className="h-12 w-full" />
                    </div>
                </div>
            </div>
        </div>
    );
}
